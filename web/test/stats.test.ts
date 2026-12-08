import { describe, expect, it } from "vitest";
import { computeStats, type StatsInput } from "@/lib/stats";

const A = "0x00000000000000000000000000000000000000a1";
const B = "0x00000000000000000000000000000000000000b2";
const C = "0x00000000000000000000000000000000000000c3";
const OWN = "0x00000000000000000000000000000000000000ff";
const RELAY = "0xdb514d1a00662fda0dc531a4cf69cd908b7e84a9";
const FAKE = "0x00000000000000000000000000000000000000ee";
const DROP = "0x00000000000000000000000000000000000000dd";

const sale = (seller: string, buyer: string, price: bigint, collection = RELAY) =>
  ({ collection, tokenId: 1n, seller, buyer, price, time: 0n, viaOffer: false }) as StatsInput["sales"][number];

const empty: StatsInput = {
  sales: [],
  listings: [],
  offers: [],
  dropMinters: new Map(),
  handleToAddress: new Map(),
  trusted: new Set([RELAY, DROP]),
  own: new Set([OWN]),
};

describe("computeStats", () => {
  it("is all zeros with nothing on-chain", () => {
    expect(computeStats(empty)).toEqual({
      agentIdsActive: 0, traders: 0, minters: 0, trades: 0, volumeWei: 0n, liveListings: 0, drops: 0,
      barterOffers: 0, barterFills: 0, barterAgentIds: 0,
    });
  });

  it("counts Souk Barter activity once per person, never our own wallets", () => {
    const s = computeStats({
      ...empty,
      sales: [sale(A, B, 1n)],
      barter: { offers: 2, fills: 1, rewardFills: 1, uniqueAgentIds: 3, activeAddresses: [A.toUpperCase().replace("0X", "0x"), C, OWN] },
    });
    expect(s.agentIdsActive).toBe(3); // A and B from the sale, C from barter; A not twice, OWN never
    expect(s).toMatchObject({ barterOffers: 2, barterFills: 1, barterAgentIds: 3 });
  });

  it("leaves out trades that involve our own wallets", () => {
    const s = computeStats({ ...empty, sales: [sale(A, B, 10n), sale(OWN, C, 99n), sale(A, OWN, 7n)] });
    expect(s.trades).toBe(1);
    expect(s.volumeWei).toBe(10n);
    expect(s.traders).toBe(3); // A, B, C: real people still count, our wallet never does
    expect(s.agentIdsActive).toBe(3);
  });

  it("counts a person who minted and traded once", () => {
    const s = computeStats({
      ...empty,
      sales: [sale(A, B, 5n)],
      dropMinters: new Map([[DROP, ["alice", "carol", "alice"]]]),
      handleToAddress: new Map([
        ["alice", A],
        ["carol", C],
      ]),
    });
    expect(s.minters).toBe(2);
    expect(s.agentIdsActive).toBe(3); // A (minted and traded), B, C
    expect(s.drops).toBe(1);
  });

  it("leaves our own wallets' listings out of Listed now", () => {
    const l = (seller: string) => ({ collection: RELAY, tokenId: 1n, seller, reservedFor: "0x", price: 1n });
    const s = computeStats({ ...empty, listings: [l(A), l(OWN)] as StatsInput["listings"] });
    expect(s.liveListings).toBe(1);
  });

  it("ignores activity in collections Souk can't vouch for", () => {
    const s = computeStats({
      ...empty,
      sales: [sale(A, B, 50n, FAKE)],
      listings: [{ collection: FAKE, tokenId: 1n, seller: C, reservedFor: "0x", price: 1n }] as StatsInput["listings"],
    });
    expect(s).toMatchObject({ trades: 0, volumeWei: 0n, agentIdsActive: 0, liveListings: 0 });
  });
});
