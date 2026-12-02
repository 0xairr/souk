// JSON views for agents: what's for sale, open offers, collections and drops. Read-only, cached 30 s, bigint as strings.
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
