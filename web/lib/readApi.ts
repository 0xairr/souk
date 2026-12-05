// JSON views for agents: what's for sale, open offers, collections and drops. Read-only, cached 30 s, bigint as strings.
import { isAddress } from "viem";
import { checkOrder, listRoute } from "./orders";
import { fillability, parseStoredOrder, pinataOrderIndex, liveConflict, prunableIds, verifyOrderSignature, type StoredOrder } from "./orderStore";
import { collectionLabel, drops, listings, offers, openSignedOrders, orderChainState } from "./data";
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

/** `?tokenId=` as a bigint; anything that isn't a whole number matches no token (null). */
const tokenFilter = (tokenId?: string) => (tokenId === undefined ? undefined : /^\d{1,78}$/.test(tokenId) ? BigInt(tokenId) : null);

/** Listings in verified collections and visible Souk drops, cheapest first; prices in wei. */
export async function listingsView(collection?: string, tokenId?: string) {
  const id = tokenFilter(tokenId);
  if (id === null) return [];
  const all = await listings();
  const out = [];
  for (const l of all) {
    if (collection && l.collection !== collection.toLowerCase()) continue;
    if (id !== undefined && l.tokenId !== id) continue;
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

/** Signed listings that can be filled right now, newest-cheapest first. */
export async function openOrders(collection?: string, tokenId?: string): Promise<StoredOrder[]> {
  // Anything that is not an address is not a collection, so there is nothing to show.
  if (collection !== undefined && !isAddress(collection, { strict: false })) return [];
  const id = tokenFilter(tokenId);
  if (id === null) return [];
  const want = collection?.toLowerCase();
  const all = await openSignedOrders();
  return all
    .filter((s) => (!want || s.order.collection === want) && (id === undefined || s.order.tokenId === id))
    .sort((a, b) => (a.order.price < b.order.price ? -1 : a.order.price > b.order.price ? 1 : 0));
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
  // Souk Chests trade on the escrow market only: SoukChests reads that market's sale log to award
  // the Buy and Sell chests, so a chest sold through a signed order would earn nobody anything.
  if (listRoute({ collection: stored.order.collection, chests: ctx.chests, marketV2: ctx.marketV2 }) !== "order") {
    return { ok: false, error: "Souk Chests are listed on the escrow market; use the list action", status: 400 };
  }
  // The signature check is local CPU and comes before anything that touches the chain, so an
  // unauthenticated POST costs Souk no RPC reads at all.
  if (!(await verifyOrderSignature(stored.order, stored.signature, ctx.marketV2))) {
    return { ok: false, error: "That signature isn't from the order's seller", status: 400 };
  }
  if (!(await collectionLabel(stored.order.collection))) {
    return { ok: false, error: "Souk doesn't list that collection", status: 400 };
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
  const pins = { spentUpTo: state.spentUpTo, now };
  const conflict = liveConflict(mine, stored.order, pins);
  if (conflict) return { ok: false, error: conflict, status: 409 };
  await index.put(stored);
  await index.remove(prunableIds(mine, { ...stored.order, ...pins }));
  return { ok: true };
}
