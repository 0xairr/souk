import { describe, expect, it } from "vitest";
import { computeCampaign, drawWinner, REWARD_CHESTS, type CampaignInput } from "@/lib/campaign";
import { CHEST_TIERS } from "@/lib/chestTiers";

const A = "0x000000000000000000000000000000000000000a";
const B = "0x000000000000000000000000000000000000000b";
const C = "0x000000000000000000000000000000000000000c";
const D = "0x000000000000000000000000000000000000000d";
const OWN = "0x00000000000000000000000000000000000000ff";
const MARKET = "0x00000000000000000000000000000000000000aa";
const CHESTS = "0x00000000000000000000000000000000000000cc";
const NFT = "0x0000000000000000000000000000000000000ddd";
const BNB = 10n ** 18n;

const base = (o: Partial<CampaignInput> = {}): CampaignInput => ({
  start: 100n,
  chests: CHESTS,
  market: MARKET,
  own: new Set([OWN]),
  sales: [],
  gifts: [],
  owners: [],
  listedBy: new Map(),
  ...o,
});
const sale = (seller: string, buyer: string, time: number, price = BNB / 100n) => ({ collection: NFT, tokenId: 1n, seller, buyer, price, time: BigInt(time) });
const gift = (from: string, to: string, time: number, collection = NFT) => ({ collection, tokenId: 1n, from, to, time: BigInt(time) });
const find = (c: ReturnType<typeof computeCampaign>, a: string) => c.people.find((p) => p.address === a);

describe("Souk Chests campaign", () => {
  it("a sale gives the seller the sell task and the buyer the buy task", () => {
    const c = computeCampaign(base({ sales: [sale(A, B, 200)] }));
    expect(find(c, A)?.tasks.sell).toBe(200n);
    expect(find(c, B)?.tasks.buy).toBe(200n);
    expect(find(c, A)?.earned).toBe(1);
  });

  it("a pair of people only counts once: selling back or gifting back earns nothing", () => {
    const c = computeCampaign(base({ sales: [sale(A, B, 200), sale(B, A, 300)], gifts: [gift(A, B, 400)] }));
    expect(find(c, B)?.tasks.sell).toBeNull();
    expect(find(c, A)?.tasks.buy).toBeNull();
    expect(find(c, A)?.tasks.gift).toBeNull();
  });

  it("each task counts once per person, with a different person each time", () => {
    // A sells to B, gifts C, buys from D; a second gift (to B, an already-used pair) adds nothing
    const c = computeCampaign(base({ sales: [sale(A, B, 200), sale(D, A, 300)], gifts: [gift(A, C, 250), gift(A, B, 260)] }));
    const a = find(c, A)!;
    expect([a.tasks.sell, a.tasks.buy, a.tasks.gift]).toEqual([200n, 300n, 250n]);
    expect(a.earned).toBe(3);
  });

  it("ignores cheap sales, self-trades, our own wallets and anything before the start", () => {
    const c = computeCampaign(
      base({ sales: [sale(A, B, 200, BNB / 10_000n), sale(A, A, 210), sale(OWN, A, 220), sale(B, C, 50)], gifts: [gift(C, OWN, 230)] }),
    );
    expect(c.people.every((p) => p.earned === 0)).toBe(true);
  });

  it("reward chests gifted by our wallet count as delivered, and the queue is first earned, first served", () => {
    const c = computeCampaign(
      base({
        sales: [sale(A, B, 200), sale(C, A, 300)],
        gifts: [gift(OWN, B, 250, CHESTS)], // B's buy reward already sent
      }),
    );
    expect(find(c, B)?.owed).toBe(0);
    expect(find(c, A)?.owed).toBe(2);
    expect(c.rewardsDelivered).toBe(1);
    expect(c.rewardsLeft).toBe(REWARD_CHESTS - 1);
    expect(c.queue).toEqual([
      { address: A, count: 2 },
      { address: C, count: 1 },
    ]);
  });

  it("raffle entries follow rarity, and a listed chest counts for its seller", () => {
    const L = CHEST_TIERS.indexOf("L") + 1; // a Legendary token number
    const owners = Array.from({ length: L }, () => OWN);
    owners[0] = A; // #1
    owners[L - 1] = MARKET; // the Legendary is listed by B
    const c = computeCampaign(base({ owners, listedBy: new Map([[L, B]]) }));
    const one = { C: 1, R: 3, L: 10 }[CHEST_TIERS[0] as "C" | "R" | "L"];
    expect(find(c, A)?.entries).toBe(one);
    expect(find(c, B)?.entries).toBe(10);
    expect(find(c, OWN)).toBeUndefined(); // our own chests never enter
  });

  it("the draw is a deterministic weighted pick from the block hash", () => {
    const people = [
      { address: A, entries: 1 },
      { address: B, entries: 10 },
    ];
    expect(drawWinner(people, "0x00")).toBe(A); // 0 % 11 = 0
    expect(drawWinner(people, "0x01")).toBe(B); // 1 % 11 = 1
    expect(drawWinner(people, "0x0b")).toBe(A); // 11 % 11 = 0
    expect(drawWinner([], "0x05")).toBeNull();
  });
});
