// Server-side data for pages: chain reads through lib/chain, memoised for 30 s per server instance.
// (Next's unstable_cache can't hold bigint values, and the chain is the only source of truth anyway.)
import "server-only";
import { formatEther, isAddress, type Address } from "viem";
import { erc721Abi } from "viem";
import { agentIdRegistryAbi, soukChestsAbi, soukDropAbi, soukMarketAbi, soukMarketV2Abi } from "./abi";
import { canNeverFill, fillability, pinataOrderIndex, verifyOrderSignature, type StoredOrder } from "./orderStore";
import { checkOrder, listRoute } from "./orders";
import { souk, type Listing, type Sale } from "./chain";
import { tokenMeta, type TokenMeta } from "./media";
import { createMemo } from "./memo";
import { nameRisk, type CollectionLabel } from "./prompts";
import { readerCtx } from "./server";
import { loadConfig } from "./config";
import { computeStats, type Stats } from "./stats";
import { computeBarterStats } from "./barter/rewards";
import { barterConfig, events as barterEvents } from "./barter/server";
import { isSoukDrop } from "./drops";
import { computeCampaign } from "./campaign";

const { memo, forget } = createMemo(30_000, 5_000);

const reader = () => souk(readerCtx());

/** What the chain says about one order's token, read exactly as `fillOrder` reads it. */
export async function orderChainState(order: StoredOrder["order"], market: Address, now: bigint) {
  const ctx = readerCtx();
  const token = { address: order.collection, abi: erc721Abi } as const;
  const [owner, approved, approvedForAll, spentUpTo, agentIds, handle] = await Promise.all([
    ctx.client.readContract({ ...token, functionName: "ownerOf", args: [order.tokenId] }),
    ctx.client.readContract({ ...token, functionName: "getApproved", args: [order.tokenId] }),
    ctx.client.readContract({ ...token, functionName: "isApprovedForAll", args: [order.seller, market] }),
    ctx.client.readContract({
      address: market,
      abi: soukMarketV2Abi,
      functionName: "spentUpTo",
      args: [order.seller, order.collection, order.tokenId],
    }),
    ctx.client.readContract({ address: ctx.registry, abi: agentIdRegistryAbi, functionName: "balanceOf", args: [order.seller] }),
    ctx.client.readContract({ address: ctx.registry, abi: agentIdRegistryAbi, functionName: "handleOf", args: [order.seller] }),
  ]);
  // The same two facts AgentIdLib.handle checks inside fillOrder.
  const sellerHasAgentId = agentIds > 0n && handle.length > 0;
  return { market, sellerHasAgentId, owner, approved, approvedForAll, spentUpTo, now };
}

/**
 * Signed listings (SoukMarketV2) that pass every check `fillOrder` makes, so neither the pages nor
 * the API can show one that would revert. The index is only a cache of signatures; the chain decides.
 */
export const openSignedOrders = () =>
  memo("orders:signed", async (): Promise<StoredOrder[]> => {
    const ctx = readerCtx();
    const market = ctx.marketV2;
    if (!market) return [];
    const index = pinataOrderIndex();
    if (!index) return [];
    const now = BigInt(Math.floor(Date.now() / 1000));
    const out: StoredOrder[] = [];
    const dead: string[] = [];
    for (const { id, stored } of await index.list({ limit: 500 })) {
      const o = stored.order;
      // The same anti-spoof gate the escrow feed uses: Souk only shows collections it vouches for.
      if (!(await collectionLabel(o.collection))) continue;
      // Chests trade on escrow only (see submitOrder); a signed chest order would show here as listed
      // and then fail to buy, because the plan routes chest purchases to the escrow market.
      if (listRoute({ collection: o.collection, chests: ctx.chests, marketV2: market }) !== "order") continue;
      // Re-check what POST checked. A pin can reach the index another way (a leaked key, a future
      // writer), and if SOUK_MARKET_V2 is ever repointed every old signature names the wrong
      // contract: without this the feed would call them fillable while every buy reverted.
      if (checkOrder(o, now)) continue;
      if (!(await verifyOrderSignature(o, stored.signature, market))) continue;
      try {
        const state = await orderChainState(o, market, now);
        if (fillability(o, state) !== null) {
          // Sold, cancelled and expired orders would otherwise stay stored for good - a sold token is
          // relisted by its buyer, so the seller's prune never runs - and crowd live listings out of
          // the 500-pin window. Only pins that can never fill again go.
          if (canNeverFill(o, state.spentUpTo, now)) dead.push(id);
          continue;
        }
      } catch {
        continue; // a token we cannot read is not something to offer for sale
      }
      out.push(stored);
    }
    if (dead.length) {
      // Best effort: another instance may have removed them already.
      await index.remove(dead).then(
        () => console.log(`orders: pruned ${dead.length} pin(s) that can never fill again`),
        () => {},
      );
    }
    return out;
  });

/**
 * Signed orders in the shape the pages already render, so every listing view shows both markets.
 * Best effort on purpose: if the order index or its chain reads fail, the pages fall back to the
 * escrow listings alone. V2 may add to the market; it must never take the escrow market down with it.
 * (/api/orders calls openSignedOrders directly, so an agent still sees the failure as a 503.)
 */
const signedAsListings = async (): Promise<Listing[]> =>
  (await openSignedOrders().catch(() => [] as StoredOrder[])).map((s) => ({
    collection: s.order.collection,
    tokenId: s.order.tokenId,
    seller: s.order.seller,
    reservedFor: s.order.reservedFor,
    price: s.order.price,
  }));

export const listings = () =>
  memo("listings", async () => [...(await reader().getListings()), ...(await signedAsListings())]);
/** After POST /api/orders saves a listing: without this, reads kept the old price for up to a minute. */
export const forgetListings = () => forget("orders:signed", "listings");
export const offers = () => memo("offers", () => reader().getOffers());
/** Signed-listing (SoukMarketV2) sales. For display only: the chest campaign must never read these. */
const salesV2 = () => memo("sales:v2", () => reader().getSalesV2());
const newestFirst = (s: Sale[]) => s.sort((a, b) => (a.time === b.time ? 0 : a.time > b.time ? -1 : 1));
/** Recent sales on both markets, newest first: what the pages list. */
export const sales = () => memo("sales", async () => newestFirst([...(await reader().getSales(200)), ...(await salesV2())]));
/** Only real contracts get collection pages; any other address 404s. */
export const isContract = (c: Address) =>
  memo(`code:${c}`, async () => ((await readerCtx().client.getCode({ address: c })) ?? "0x").length > 2);
/** Every escrow-market sale: the chest campaign's source, because SoukChests honours only those. */
export const allSalesEver = () => memo("sales:all", () => reader().getSales());
/** Every sale on both markets, newest first: collection sold counts and floors. */
export const everySale = () => memo("sales:every", async () => newestFirst([...(await allSalesEver()), ...(await salesV2())]));
export const drops = () => memo("drops", () => reader().getDrops());
/** Drops shown on the home, market and drops pages (unlisted ones still count in analytics). */
export const listedDrops = async () => {
  const unlisted = loadConfig().unlistedDrops;
  return (await drops()).filter((d) => !unlisted.has(d.address));
};
export const dropMinters = (d: Address) => memo(`minters:${d}`, () => reader().getDropMinters(d));
/** A drop's early phases (GTD, FCFS) and which phase is open now (index phases.length = the main mint). */
export const dropPhases = (d: Address) =>
  memo(`phases:${d}`, async () => {
    const client = readerCtx().client;
    const [phases, [started, index, kind]] = await Promise.all([
      client.readContract({ address: d, abi: soukDropAbi, functionName: "phases" }),
      client.readContract({ address: d, abi: soukDropAbi, functionName: "currentPhase" }),
    ]);
    return { phases, current: { started, index: Number(index), kind } };
  });
export const handleOf = (a: Address) => memo(`handle:${a}`, () => reader().handleOf(a));
export const shopListings = (handle: string) => memo(`shop:${handle}`, () => reader().shopListings(handle));
export const holdings = (wallet: Address) => memo(`holdings:${wallet}`, () => reader().holdings(wallet));
/** Souk has hidden this drop: its pages 404 and nothing on the site offers it. */
export const isHidden = (c: Address) => readerCtx().hiddenDrops.has(c);
export const meta = (c: Address, id: bigint): Promise<TokenMeta | null> =>
  memo(`meta:${c}:${id}`, () => tokenMeta(readerCtx(), c, id));

export const ownerOfHandle = (handle: string) =>
  memo(`owner:${handle}`, async () => {
    const ctx = readerCtx();
    const a = await ctx.client.readContract({
      address: ctx.registry,
      abi: [{ type: "function", name: "ownerOfHandle", stateMutability: "view", inputs: [{ type: "string" }], outputs: [{ type: "address" }] }] as const,
      functionName: "ownerOfHandle",
      args: [handle],
    });
    return /^0x0{40}$/i.test(a) ? null : (a.toLowerCase() as Address);
  });

/** Completed trades on both markets (each counts its own). */
export const tradesOf = (a: Address) =>
  memo(`trades:${a}`, async () => {
    const { client, market, marketV2 } = readerCtx();
    const [escrow, signed] = await Promise.all([
      client.readContract({ address: market, abi: soukMarketAbi, functionName: "trades", args: [a] }),
      marketV2 ? client.readContract({ address: marketV2, abi: soukMarketV2Abi, functionName: "trades", args: [a] }) : 0n,
    ]);
    return escrow + signed;
  });

export const ownerOf = (c: Address, id: bigint) =>
  memo(`ownerOf:${c}:${id}`, async () => {
    try {
      return ((await readerCtx().client.readContract({ address: c, abi: erc721Abi, functionName: "ownerOf", args: [id] })) as string).toLowerCase() as Address;
    } catch {
      return null;
    }
  });

/**
 * How Souk labels a collection: one of the checked hackathon collections ("verified"), a Souk drop (named by its
 * creator, so never shown as verified, and flagged if it copies a verified name), or null for anything else.
 */
export const collectionLabel = (c: Address) =>
  memo(`label:${c}`, async (): Promise<CollectionLabel | null> => {
    const ctx = readerCtx();
    const v = ctx.verified.find((x) => x.address === c);
    if (v) return { name: v.name, kind: "verified" };
    if (ctx.chests && c === ctx.chests.toLowerCase()) {
      const creator = await ctx.client.readContract({ address: ctx.chests, abi: soukChestsAbi, functionName: "creator" });
      const [handle] = await reader().handlesOf([creator]);
      return { name: "Souk Chests", kind: "drop", creatorHandle: handle ?? undefined };
    }
    const isDrop = await isSoukDrop(ctx, c);
    if (isDrop && !ctx.hiddenDrops.has(c)) {
      const d = (await drops()).find((x) => x.address === c);
      if (d) {
        const risk = nameRisk(d.name, ctx.verified.map((x) => x.name));
        return { name: d.name, kind: "drop", creatorHandle: d.creatorHandle, ...risk };
      }
    }
    return null;
  });

// ------------------------------------------------------------------ formatting

export function parseCollection(raw: string): Address | null {
  return isAddress(raw, { strict: false }) ? (raw.toLowerCase() as Address) : null;
}

export const bnb = (wei: bigint) => `${formatEther(wei)} BNB`;

export function short(a: string) {
  return `${a.slice(0, 6)}…${a.slice(-4)}`;
}

export function ago(unixSeconds: bigint, now = Date.now() / 1000) {
  const s = Math.max(0, Math.floor(now - Number(unixSeconds)));
  if (s < 90) return "just now";
  if (s < 5400) return `${Math.round(s / 60)} min ago`;
  if (s < 129_600) return `${Math.round(s / 3600)} h ago`;
  return `${Math.round(s / 86_400)} days ago`;
}

export const byCollection = (ls: Listing[], c: Address) => ls.filter((l) => l.collection === c);

/** Honest public figures (lib/stats.ts), recomputed at most every 30 s from every sale, listing, offer and mint. */
export const stats = (): Promise<Stats> =>
  memo("stats", async () => {
    const r = reader();
    // Both markets' sales. computeStats keeps only vouched collections and drops our own wallets, which
    // is what stops a self-deployed collection inflating the numbers through signed orders.
    const [escrowSales, v2Sales, ls, os, ds] = await Promise.all([
      r.getSales(),
      r.getSalesV2(),
      listings(),
      offers(),
      drops(),
    ]);
    const allSales = [...escrowSales, ...v2Sales];
    const minters = new Map(await Promise.all(ds.map(async (d) => [d.address, await dropMinters(d.address)] as const)));
    const handles = [...new Set([...minters.values()].flat())];
    const addrs = await r.ownerOfHandles(handles);
    const handleToAddress = new Map<string, string>();
    handles.forEach((h, i) => addrs[i] && handleToAddress.set(h, addrs[i]!));
    const ctx = readerCtx();
    const trusted = new Set<string>([...ctx.verified.map((v) => v.address), ...ds.map((d) => d.address), ...(ctx.chests ? [ctx.chests.toLowerCase()] : [])]);
    const own = loadConfig().ownWallets;
    const barter = barterConfig() ? computeBarterStats(await barterEvents(), own, trusted) : undefined;
    return computeStats({ sales: allSales, listings: ls, offers: os, dropMinters: minters, handleToAddress, trusted, own, chestMinters: (await campaign())?.chestMinters, barter });
  });

/** The Souk Chests campaign from chain data: claims, what each person can claim now, and raffle entries. Null until set up. */
export const campaign = () =>
  memo("campaign", async () => {
    const c = loadConfig();
    if (!c.chests) return null;
    const r = reader();
    const [chain, ls, allSales, gifts] = await Promise.all([r.getChests(c.chests, c.chestsBlock), listings(), allSalesEver(), r.getGifts()]);
    const chests = c.chests.toLowerCase();
    const listedBy = new Map(ls.filter((l) => l.collection === chests).map((l) => [Number(l.tokenId), l.seller as string]));
    const result = computeCampaign({
      start: chain.start,
      market: c.market,
      team: c.ownWallets,
      sales: [...allSales].reverse(), // oldest first = market index order
      gifts,
      claims: chain.claims,
      tokens: chain.tokens,
      listedBy,
    });
    const addrs = result.people.map((p) => p.address as Address);
    const names = await r.handlesOf(addrs);
    return { ...result, ...chain, chests: chests as Address, handles: new Map<string, string | null>(addrs.map((a, i) => [a, names[i]])) };
  });
export type CampaignData = NonNullable<Awaited<ReturnType<typeof campaign>>>;

/** Address that owns a .ai name now (null if nobody). */
export const addressOfName = (name: string) => memo(`name:${name}`, async () => (await reader().ownerOfHandles([name]))[0]);

/** Just the Souk Chests counters (one call), for the nav and home page. Null until set up. */
export const chestStatus = () =>
  memo("chest-status", async () => {
    const c = loadConfig();
    if (!c.chests) return null;
    const [total, publicCount, claimCount, , , start] = await readerCtx().client.readContract({ address: c.chests, abi: soukChestsAbi, functionName: "status" });
    const now = BigInt(Math.floor(Date.now() / 1000));
    return { total, publicCount, claimCount, start, live: now >= start && publicCount < 299, soon: now < start };
  });
