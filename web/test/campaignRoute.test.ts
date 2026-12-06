import { describe, expect, it, vi } from "vitest";

// Souk never turns a .ai name into a wallet address for someone else (a hackathon red line).
const ALICE = "0x00000000000000000000000000000000000000a1";
vi.mock("@/lib/data", () => ({
  addressOfName: vi.fn(async () => ALICE),
  campaign: vi.fn(async () => ({
    chests: "0x00000000000000000000000000000000000000c0",
    start: 1n,
    total: 1,
    publicCount: 1,
    claimCount: 0,
    teamMinted: true,
    claimsLeft: 10,
    soldOutBlock: 0n,
    people: [{ address: ALICE, chests: 1, tiers: { common: 1 }, tasks: { buy: { claimed: false, claimable: null } } }],
    handles: new Map([[ALICE, "alice"]]),
    tokens: [],
  })),
}));

const get = async (q: string) => (await import("@/app/api/campaign/route")).GET(new Request(`https://souk.test/api/campaign${q}`));

describe("GET /api/campaign", () => {
  it("answers a name with its progress but never its wallet address", async () => {
    const body = await (await get("?name=alice.ai")).json();
    expect(body).toMatchObject({ ok: true, name: "alice", chests: 1 });
    expect(JSON.stringify(body)).not.toContain(ALICE);
  });

  it("lists holders by name without pairing names to addresses", async () => {
    const body = await (await get("")).json();
    expect(body.holders).toEqual([{ name: "alice", chests: 1, rarities: { common: 1 } }]);
  });
});
