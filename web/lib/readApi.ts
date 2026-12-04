// JSON views for agents: what's for sale, open offers, collections and drops. Read-only, cached 30 s, bigint as strings.
import { erc721Abi } from "viem";
import { soukMarketV2Abi } from "./abi";
import { checkOrder } from "./orders";
import { fillability, parseStoredOrder, pinataOrderIndex, verifyOrderSignature, type StoredOrder } from "./orderStore";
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

/** Signed listings that pass every check `fillOrder` makes, so the feed never shows a dud. */
export async function openOrders(collection?: string): Promise<StoredOrder[]> {
  const ctx = readerCtx();
  if (!ctx.marketV2) return [];
  const index = pinataOrderIndex();
  if (!index) throw new Error("The order index isn't configured on this server");
  const market = ctx.marketV2;
  const now = BigInt(Math.floor(Date.now() / 1000));
  const out: StoredOrder[] = [];
  for (const s of await index.all()) {
    const o = s.order;
    if (collection && o.collection !== collection.toLowerCase()) continue;
    // The same anti-spoof gate the escrow feed uses: Souk only shows collections it vouches for.
    if (!(await collectionLabel(o.collection))) continue;
    const token = { address: o.collection, abi: erc721Abi } as const;
    let state;
    try {
      const [owner, approved, approvedForAll, spentUpTo] = await Promise.all([
        ctx.client.readContract({ ...token, functionName: "ownerOf", args: [o.tokenId] }),
        ctx.client.readContract({ ...token, functionName: "getApproved", args: [o.tokenId] }),
        ctx.client.readContract({ ...token, functionName: "isApprovedForAll", args: [o.seller, market] }),
        ctx.client.readContract({
          address: market,
          abi: soukMarketV2Abi,
          functionName: "spentUpTo",
          args: [o.seller, o.collection, o.tokenId],
        }),
      ]);
      state = { market, owner, approved, approvedForAll, spentUpTo, now };
    } catch {
      continue; // a token we cannot read is not something to offer for sale
    }
    if (fillability(o, state) === null) out.push(s);
  }
  return out.sort((a, b) => (a.order.price < b.order.price ? -1 : a.order.price > b.order.price ? 1 : 0));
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
  const bad = checkOrder(stored.order);
  if (bad) return { ok: false, error: bad, status: 400 };
  if (!(await collectionLabel(stored.order.collection))) {
    return { ok: false, error: "Souk doesn't list that collection", status: 400 };
  }
  if (!(await verifyOrderSignature(stored.order, stored.signature, ctx.marketV2))) {
    return { ok: false, error: "That signature isn't from the order's seller", status: 400 };
  }
  await index.put(stored);
  return { ok: true };
}
