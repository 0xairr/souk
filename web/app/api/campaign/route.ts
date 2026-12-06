import { tierOfArt } from "@/lib/campaign";
import { addressOfName, campaign } from "@/lib/data";

export const dynamic = "force-dynamic";

const toJson = (v: unknown) => JSON.parse(JSON.stringify(v, (_, x) => (typeof x === "bigint" ? x.toString() : x)));

/**
 * GET /api/campaign             counters, holders and the latest chests
 * GET /api/campaign?name=alice  one person's tasks (claimed / claimable record), chests and rarities
 * Neither answer pairs a .ai name with a wallet address: Souk never looks up someone's wallet by name.
 */
export async function GET(req: Request) {
  const c = await campaign();
  if (!c) return Response.json({ ok: false, error: "The Souk Chests campaign hasn't opened yet." }, { status: 404 });
  const name = new URL(req.url).searchParams.get("name")?.trim().toLowerCase().replace(/\.ai$/, "");
  if (name) {
    if (!/^[a-z0-9]{1,64}$/.test(name)) return Response.json({ ok: false, error: "name must be a .ai name like alice" }, { status: 400 });
    const address = await addressOfName(name);
    const p = address ? c.people.find((x) => x.address === address) : undefined;
    return Response.json(
      toJson({
        ok: true,
        name,
        tasks: p?.tasks ?? null,
        chests: p?.chests ?? 0,
        rarities: p?.tiers ?? null,
        next: p && Object.values(p.tasks).some((t) => t.claimable !== null) ? "Use the chest-claim action to claim." : null,
      }),
    );
  }
  return Response.json(
    toJson({
      ok: true,
      contract: c.chests,
      start: c.start,
      minted: { total: c.total, public: c.publicCount, claimed: c.claimCount, team: c.teamMinted },
      claimsLeft: c.claimsLeft,
      soldOutBlock: c.soldOutBlock || null,
      holders: c.people.filter((p) => p.chests > 0).map((p) => ({ name: c.handles.get(p.address) ?? null, chests: p.chests, rarities: p.tiers })),
      latest: c.tokens.slice(-20).map((t, i, a) => ({ id: c.total - a.length + i + 1, art: t.art, rarity: tierOfArt(t.art), owner: t.owner })),
    }),
  );
}
