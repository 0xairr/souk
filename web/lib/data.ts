// Server-side data for pages: chain reads through lib/chain, memoised for 30 s per server instance.
// (Next's unstable_cache can't hold bigint values, and the chain is the only source of truth anyway.)
import "server-only";
import { formatEther, isAddress, type Address } from "viem";
import { erc721Abi } from "viem";
import { soukLaunchpadAbi, soukMarketAbi } from "./abi";
import { souk, type Listing } from "./chain";
import { tokenMeta, type TokenMeta } from "./media";
import { readerCtx } from "./server";

const TTL = 30_000;
const store = new Map<string, { at: number; value: Promise<unknown> }>();

function memo<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const now = Date.now();
  const hit = store.get(key);
  if (hit && now - hit.at < TTL) return hit.value as Promise<T>;
  const value = fn();
  store.set(key, { at: now, value });
  value.catch(() => store.delete(key));
  return value;
}

const reader = () => souk(readerCtx());

export const listings = () => memo("listings", () => reader().getListings());
export const offers = () => memo("offers", () => reader().getOffers());
export const sales = () => memo("sales", () => reader().getSales(200));
export const drops = () => memo("drops", () => reader().getDrops());
export const handleOf = (a: Address) => memo(`handle:${a}`, () => reader().handleOf(a));
export const shopListings = (handle: string) => memo(`shop:${handle}`, () => reader().shopListings(handle));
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

export const tradesOf = (a: Address) =>
  memo(`trades:${a}`, () => readerCtx().client.readContract({ address: readerCtx().market, abi: soukMarketAbi, functionName: "trades", args: [a] }));

export const ownerOf = (c: Address, id: bigint) =>
  memo(`ownerOf:${c}:${id}`, async () => {
    try {
      return ((await readerCtx().client.readContract({ address: c, abi: erc721Abi, functionName: "ownerOf", args: [id] })) as string).toLowerCase() as Address;
    } catch {
      return null;
    }
  });

/** What a collection is called on Souk: a verified name, a Souk drop's name, or null for an unverified one. */
export const collectionLabel = (c: Address) =>
  memo(`label:${c}`, async (): Promise<{ name: string; verified: boolean; isDrop: boolean } | null> => {
    const ctx = readerCtx();
    const v = ctx.verified.find((x) => x.address === c);
    if (v) return { name: v.name, verified: true, isDrop: false };
    const isDrop = await ctx.client.readContract({ address: ctx.launchpad, abi: soukLaunchpadAbi, functionName: "isDrop", args: [c] });
    if (isDrop && !ctx.hiddenDrops.has(c)) {
      const d = (await drops()).find((x) => x.address === c);
      if (d) return { name: d.name, verified: true, isDrop: true };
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
