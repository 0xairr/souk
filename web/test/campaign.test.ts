import { describe, expect, it } from "vitest";
import { computeCampaign, drawWinner, CLAIM_CHESTS, type CampaignInput } from "@/lib/campaign";
import { CHEST_TIERS } from "@/lib/chestTiers";

const A = "0x000000000000000000000000000000000000000a";
const B = "0x000000000000000000000000000000000000000b";
const C = "0x000000000000000000000000000000000000000c";
const TEAM = "0x00000000000000000000000000000000000000ff";
const MARKET = "0x00000000000000000000000000000000000000aa";
const BNB = 10n ** 18n;

const base = (o: Partial<CampaignInput> = {}): CampaignInput => ({
  start: 100n,
  market: MARKET,
  team: new Set([TEAM]),
  sales: [],
  gifts: [],
  claims: [],
  tokens: [],
  listedBy: new Map(),
  ...o,
});
const sale = (seller: string, buyer: string, time: number, price = BNB / 100n) => ({ seller, buyer, price, time: BigInt(time) });
const gift = (from: string, to: string, time: number) => ({ from, to, time: BigInt(time) });
const find = (c: ReturnType<typeof computeCampaign>, a: string) => c.people.find((p) => p.address === a)!;

describe("Souk Chests campaign (mirrors SoukChests)", () => {
  it("both sides of one sale can claim from it", () => {
    const c = computeCampaign(base({ sales: [sale(A, B, 200)] }));
    expect(find(c, A).tasks.sell.claimable).toBe(0);
    expect(find(c, B).tasks.buy.claimable).toBe(0);
  });

  it("a pair is tied to the first record claimed between them", () => {
    const sales = [sale(A, B, 200), sale(B, A, 300)];
    const c = computeCampaign(base({ sales, gifts: [gift(A, B, 400)], claims: [{ who: A, task: 1, record: 0n }] }));
    expect(find(c, A).tasks.sell.claimed).toBe(true);
    expect(find(c, A).tasks.buy.claimable).toBeNull(); // sale 1 is A-B too
    expect(find(c, A).tasks.gift.claimable).toBeNull();
    expect(find(c, B).tasks.buy.claimable).toBe(0); // the same record is fine
  });

  it("picks the next usable record when the first is tied elsewhere", () => {
    const sales = [sale(B, A, 200), sale(C, A, 300)];
    const c = computeCampaign(base({ sales, gifts: [gift(A, B, 150)], claims: [{ who: A, task: 2, record: 0n }] }));
    expect(find(c, A).tasks.buy.claimable).toBe(1); // sale 0 is with B, already tied to the gift
  });

  it("ignores cheap sales, self-trades, the team and anything before the start", () => {
    const c = computeCampaign(base({ sales: [sale(A, B, 200, BNB / 10_000n), sale(A, A, 210), sale(TEAM, A, 220), sale(B, C, 50)], gifts: [gift(C, TEAM, 230)] }));
    for (const p of c.people) for (const t of Object.values(p.tasks)) expect(t.claimable).toBeNull();
  });

  it("counts claims left", () => {
    const c = computeCampaign(base({ sales: [sale(A, B, 200)], claims: [{ who: A, task: 1, record: 0n }, { who: B, task: 0, record: 0n }] }));
    expect(c.claimsLeft).toBe(CLAIM_CHESTS - 2);
    expect(find(c, B).claimed).toBe(1);
  });

  it("raffle entries follow each chest's art rarity; a listed chest counts for its seller; the team never enters", () => {
    const L = CHEST_TIERS.indexOf("L") + 1;
    const C1 = CHEST_TIERS.indexOf("C") + 1;
    const tokens = [
      { owner: A, art: C1 },
      { owner: MARKET, art: L },
      { owner: TEAM, art: L },
    ];
    const c = computeCampaign(base({ tokens, listedBy: new Map([[2, B]]) }));
    expect(find(c, A).entries).toBe(1);
    expect(find(c, B).entries).toBe(10);
    expect(c.people.find((p) => p.address === TEAM)).toBeUndefined();
    expect(c.totalEntries).toBe(11);
  });

  it("the draw is a deterministic weighted pick from the block hash", () => {
    const people = [
      { address: A, entries: 1 },
      { address: B, entries: 10 },
    ];
    expect(drawWinner(people, "0x00")).toBe(A);
    expect(drawWinner(people, "0x01")).toBe(B);
    expect(drawWinner(people, "0x0b")).toBe(A);
    expect(drawWinner([], "0x05")).toBeNull();
  });
});
