// One-token lookups on the read API: an agent confirming a new price shouldn't have to page through
// every listing Souk has.
import { describe, expect, it, vi } from "vitest";

const C = "0x00000000000000000000000000000000000000c1";
const order = (tokenId: bigint, price: bigint) => ({ order: { collection: C, tokenId, price }, signature: "0x" });
const listing = (tokenId: bigint, price: bigint) => ({ collection: C, tokenId, price, seller: "0x1", reservedFor: `0x${"0".repeat(64)}` });

vi.mock("@/lib/data", () => ({
  openSignedOrders: vi.fn(async () => [order(1n, 5n), order(2n, 3n), order(2n, 9n)]),
  listings: vi.fn(async () => [listing(1n, 5n), listing(2n, 3n)]),
  collectionLabel: vi.fn(async () => ({ kind: "drop" })),
}));
vi.mock("@/lib/server", () => ({ readerCtx: vi.fn() }));

import { listingsView, openOrders } from "@/lib/readApi";

describe("?tokenId= on /api/orders and /api/listings", () => {
  it("returns only that token's orders", async () => {
    expect((await openOrders(C, "2")).map((s) => s.order.price)).toEqual([3n, 9n]);
    expect(await openOrders(C, "3")).toEqual([]);
  });

  it("returns only that token's listing", async () => {
    expect((await listingsView(C, "1")).map((l) => l.tokenId)).toEqual([1n]);
  });

  it("treats a tokenId that isn't a whole number as matching nothing", async () => {
    expect(await openOrders(C, "abc")).toEqual([]);
    expect(await listingsView(C, "-1")).toEqual([]);
  });

  it("keeps today's behaviour without it", async () => {
    expect(await openOrders(C)).toHaveLength(3);
    expect(await listingsView(C)).toHaveLength(2);
  });
});
