// JSON views for agents: what's for sale, open offers, collections and drops. Read-only, cached 30 s, bigint as strings.
import { erc721Abi, isAddress, type Address } from "viem";
import { soukMarketV2Abi } from "./abi";
import { checkOrder } from "./orders";
import { fillability, parseStoredOrder, pinataOrderIndex, supersededIds, verifyOrderSignature, type StoredOrder } from "./orderStore";
import { createMemo } from "./memo";
import { collectionLabel, drops, listings, offers } from "./data";
import { readerCtx } from "./server";

const j = (v: unknown) => JSON.parse(JSON.stringify(v, (_, x) => (typeof x === "bigint" ? x.toString() : x)));
const headers = { "cache-control": "public, max-age=15" };

export async function json(build: () => Promise<unknown>) {
  try {
    return Response.json(j(await build()), { headers });
  } catch {
    return Response.json({ error: "The chain could not be read right now; try again shortly" }, { status: 503 });
  }
}

/** Listings in verified collections and visible Souk drops, cheapest first; prices in wei. */
export async function listingsView(collection?: string) {
  const all = await listings();
  const out = [];
  for (const l of all) {
    if (collection && l.collection !== collection.toLowerCase()) continue;
    const label = await collectionLabel(l.collection);
    if (!label) continue;
    out.push({ ...l, reserved: l.reservedFor !== `0x${"0".repeat(64)}`, collectionKind: label.kind });
  }
  return out.sort((a, b) => (a.price < b.price ? -1 : a.price > b.price ? 1 : 0));
}

export async function offersView(collection?: string) {
  return (await offers()).filter((o) => !o.expired && (!collection || o.collection === collection.toLowerCase()));
}

export async function collectionsView() {
  const ctx = readerCtx();
  const ds = await drops();
  return [
    ...ctx.verified.map((v) => ({ address: v.address, kind: "verified", name: v.name })),
    ...ds.map((d) => ({ address: d.address, kind: "drop", creator: `${d.creatorHandle}.ai` })),
  ];
}

/** The most pins one request will read. Bounds the work a visitor can ask of the feed. */
const MAX_INDEX_SCAN = 500;
const ordersMemo = createMemo(30_000, 64);

/** What the chain says about one order's token, read exactly as `fillOrder` reads it. */
async function orderChainState(order: StoredOrder["order"], market: Address, now: bigint) {
  const ctx = readerCtx();
  const token = { address: order.collection, abi: erc721Abi } as const;
  const [owner, approved, approvedForAll, spentUpTo] = await Promise.all([
    ctx.client.readContract({ ...token, functionName: "ownerOf", args: [order.tokenId] }),
    ctx.client.readContract({ ...token, functionName: "getApproved", args: [order.tokenId] }),
    ctx.client.readContract({ ...token, functionName: "isApprovedForAll", args: [order.seller, market] }),
    ctx.client.readContract({
      address: market,
      abi: soukMarketV2Abi,
      functionName: "spentUpTo",
      args: [order.seller, order.collection, order.tokenId],
    }),
  ]);
  return { market, owner, approved, approvedForAll, spentUpTo, now };
}

/** Signed listings that pass every check `fillOrder` makes, so the feed never shows a dud. */
export async function openOrders(collection?: string): Promise<StoredOrder[]> {
  const ctx = readerCtx();
  if (!ctx.marketV2) return [];
  // The memo is capped at 64 entries, so an unchecked query string could churn it and evict the
  // real feeds. Anything that is not an address is not a collection, so there is nothing to show.
  if (collection !== undefined && !isAddress(collection, { strict: false })) return [];
  const filter = collection?.toLowerCase() as Address | undefined;
  const index = pinataOrderIndex();
  if (!index) throw new Error("order index not configured");
  const market = ctx.marketV2;
  return ordersMemo.memo(filter ?? "all", async () => {
    const now = BigInt(Math.floor(Date.now() / 1000));
    const out: StoredOrder[] = [];
    for (const { stored: s } of await index.list({ limit: MAX_INDEX_SCAN, collection: filter })) {
      const o = s.order;
      // The same anti-spoof gate the escrow feed uses: Souk only shows collections it vouches for.
      if (!(await collectionLabel(o.collection))) continue;
      try {
        if (fillability(o, await orderChainState(o, market, now)) !== null) continue;
      } catch {
        continue; // a token we cannot read is not something to offer for sale
      }
      out.push(s);
    }
    return out.sort((a, b) => (a.order.price < b.order.price ? -1 : a.order.price > b.order.price ? 1 : 0));
  });
}

/** Store a listing its seller signed. Returns the reason and an HTTP status when it is refused. */
export async function submitOrder(
  body: unknown,
): Promise<{ ok: true } | { ok: false; error: string; status: number }> {
  const ctx = readerCtx();
  if (!ctx.marketV2) return { ok: false, error: "Signed listings aren't enabled on this server", status: 503 };
  const index = pinataOrderIndex();
  if (!index) return { ok: false, error: "The order index isn't configured on this server", status: 503 };

  let stored;
  try {
    stored = parseStoredOrder(body);
  } catch (err) {
    return { ok: false, error: (err as Error).message, status: 400 };
  }
  const nowSec = BigInt(Math.floor(Date.now() / 1000));
  const bad = checkOrder(stored.order, nowSec);
  if (bad) return { ok: false, error: bad, status: 400 };
  if (!(await collectionLabel(stored.order.collection))) {
    return { ok: false, error: "Souk doesn't list that collection", status: 400 };
  }
  if (!(await verifyOrderSignature(stored.order, stored.signature, ctx.marketV2))) {
    return { ok: false, error: "That signature isn't from the order's seller", status: 400 };
  }
  // Refuse anything that could not be filled this second. Without this, a signature costs nothing to
  // make for a token you do not own, and the index would grow without bound while every GET paid
  // four chain reads per junk entry. Owning and approving the token is the cost of taking a slot.
  const now = nowSec;
  let state;
  try {
    state = await orderChainState(stored.order, ctx.marketV2, now);
  } catch {
    return { ok: false, error: "That token could not be read on-chain", status: 400 };
  }
  const why = fillability(stored.order, state);
  if (why) return { ok: false, error: why, status: 400 };

  // Replace this seller's earlier orders for this token rather than piling up beside them.
  const mine = await index.list({
    limit: 50,
    collection: stored.order.collection,
    tokenId: stored.order.tokenId,
    seller: stored.order.seller,
  });
  await index.put(stored);
  await index.remove(supersededIds(mine, stored.order, state.spentUpTo));
  return { ok: true };
}
