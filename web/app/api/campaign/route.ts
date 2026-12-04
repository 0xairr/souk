import { campaign } from "@/lib/data";

export const dynamic = "force-dynamic";

const toJson = (v: unknown) => JSON.parse(JSON.stringify(v, (_, x) => (typeof x === "bigint" ? x.toString() : x)));

/**
 * GET /api/campaign            totals, the reward queue and the raffle entry list (the draw's input, in order)
 * GET /api/campaign?name=alice one person's tasks, reward chests and entries
 */
export async function GET(req: Request) {
  const c = await campaign();
  if (!c) return Response.json({ ok: false, error: "The Souk Chests campaign hasn't started yet." }, { status: 404 });
  const name = new URL(req.url).searchParams.get("name")?.trim().toLowerCase().replace(/\.ai$/, "");
  const withName = (p: (typeof c.people)[number]) => ({ name: c.handles.get(p.address) ?? null, ...p });
  if (name) {
    const p = c.people.find((x) => c.handles.get(x.address) === name);
    return Response.json(toJson({ ok: true, person: p ? withName(p) : null }));
  }
  return Response.json(
    toJson({
      ok: true,
      drop: c.drop,
      minted: c.minted,
      rewardsDelivered: c.rewardsDelivered,
      rewardsLeft: c.rewardsLeft,
      totalEntries: c.totalEntries,
      queue: c.queue.map((q) => ({ name: c.handles.get(q.address) ?? null, ...q })),
      entries: c.people.filter((p) => p.entries > 0).map((p) => ({ name: c.handles.get(p.address) ?? null, address: p.address, entries: p.entries })),
    }),
  );
}
