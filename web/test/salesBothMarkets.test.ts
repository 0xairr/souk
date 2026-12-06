// Pages list sales from both markets. A signed-listing (SoukMarketV2) sale used to show nowhere but the
// /stats headline: token page, collection Sales tab, home and /stats tables all read the escrow market only.
// The chest campaign must still see escrow sales only (SoukChests reads the escrow market's sale log).
import { describe, expect, it, vi } from "vitest";

const C = "0x00000000000000000000000000000000000000c1";
const MARKET = "0x00000000000000000000000000000000000000e1";
const MARKET_V2 = "0x00000000000000000000000000000000000000e2";
const A = "0x00000000000000000000000000000000000000a1";
const sale = (tokenId: bigint, time: bigint) => ({ collection: C, tokenId, seller: A, buyer: A, price: 1n, time, viaOffer: false });

const reader = {
  getSales: vi.fn(async () => [sale(4n, 300n), sale(1n, 100n)]), // newest first, as the chain reader returns them
  getSalesV2: vi.fn(async () => [sale(2n, 200n)]),
};
const ctx = {
  market: MARKET,
  marketV2: MARKET_V2 as string | undefined,
  client: { readContract: vi.fn(async ({ address }: { address: string }) => (address === MARKET ? 2n : 3n)) },
};
vi.mock("@/lib/chain", () => ({ souk: () => reader }));
vi.mock("@/lib/server", () => ({ readerCtx: () => ctx }));

import { allSalesEver, everySale, sales, tradesOf } from "@/lib/data";

describe("sales shown on pages", () => {
  it("recent sales come from both markets, newest first", async () => {
    expect((await sales()).map((s) => s.tokenId)).toEqual([4n, 2n, 1n]);
  });

  it("every sale ever (collection sold counts) comes from both markets", async () => {
    expect((await everySale()).map((s) => s.tokenId)).toEqual([4n, 2n, 1n]);
  });

  it("the chest campaign's source stays on the escrow market", async () => {
    expect((await allSalesEver()).map((s) => s.tokenId)).toEqual([4n, 1n]);
  });
});

describe("a shop's completed trades", () => {
  it("adds both markets' counts", async () => {
    expect(await tradesOf(A)).toBe(5n);
  });

  it("is the escrow count alone when V2 is off", async () => {
    ctx.marketV2 = undefined;
    expect(await tradesOf("0x00000000000000000000000000000000000000a2")).toBe(2n);
  });
});
