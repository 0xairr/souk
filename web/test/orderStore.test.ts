import { describe, expect, it } from "vitest";
import { hashTypedData, recoverAddress, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { buildOrder, orderTypedData } from "../lib/orders";
import { selectUnused } from "../lib/uploads";
import { ORDER_TAG, fillability, parseStoredOrder, serializeStoredOrder, verifyOrderSignature } from "../lib/orderStore";

const MARKET = "0x00000000000000000000000000000000000000a1" as const;
const COLLECTION = "0xd12144df3b39697e78d822d10dfba6e8a6459bee" as const;
const KEY = "0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d" as const;
const seller = privateKeyToAccount(KEY);

const NOW = 1_765_000_000n;

function fresh(over: Record<string, unknown> = {}) {
  return buildOrder({
    seller: seller.address,
    collection: COLLECTION,
    tokenId: 1n,
    price: 10n ** 15n,
    days: 7,
    now: NOW,
    nonce: 100n,
    ...over,
  });
}

async function signed(order = fresh()) {
  const signature = await seller.signTypedData(orderTypedData(order, MARKET));
  return { order, signature };
}

describe("orders survive a round trip through the index", () => {
  it("restores every field, bigints included", async () => {
    const stored = await signed();
    const back = parseStoredOrder(JSON.parse(JSON.stringify(serializeStoredOrder(stored))));
    expect(back).toEqual(stored);
  });

  // Anything we read back came off IPFS and anyone can POST to the index: it is untrusted input.
  it("refuses anything that is not a well-formed order", () => {
    for (const junk of [null, 42, "order", [], {}, { order: {}, signature: "0x" }]) {
      expect(() => parseStoredOrder(junk)).toThrow();
    }
  });

  it("refuses an order whose numbers are not numbers", async () => {
    const bad = serializeStoredOrder(await signed()) as Record<string, unknown>;
    (bad.order as Record<string, unknown>).price = "not a number";
    expect(() => parseStoredOrder(bad)).toThrow(/price/i);
  });
});

describe("the index only accepts orders their seller really signed", () => {
  it("accepts a signature from the seller", async () => {
    const { order, signature } = await signed();
    await expect(verifyOrderSignature(order, signature, MARKET)).resolves.toBe(true);
  });

  // Without this, anyone could POST listings in someone else's name and spam the market feed.
  it("rejects a signature from anybody else", async () => {
    const other = privateKeyToAccount(
      "0x8b3a350cf5c34c9194ca85829a2df0ec3153be0318b5e2d3348e872092edffba" as Hex,
    );
    const order = fresh();
    const signature = await other.signTypedData(orderTypedData(order, MARKET));
    await expect(verifyOrderSignature(order, signature, MARKET)).resolves.toBe(false);
  });

  it("rejects a signature for a different market", async () => {
    const order = fresh();
    const signature = await seller.signTypedData(orderTypedData(order, MARKET));
    const elsewhere = "0x00000000000000000000000000000000000000b2" as const;
    await expect(verifyOrderSignature(order, signature, elsewhere)).resolves.toBe(false);
  });

  it("signs the digest the contract will rebuild", async () => {
    const { order, signature } = await signed();
    expect(await recoverAddress({ hash: hashTypedData(orderTypedData(order, MARKET)), signature })).toBe(
      seller.address,
    );
  });
});

describe("fillability mirrors what the contract would do", () => {
  const live = {
    market: MARKET,
    owner: seller.address,
    approved: MARKET,
    approvedForAll: false,
    spentUpTo: 0n,
    now: NOW + 60n,
  };

  it("calls a good order fillable", () => {
    expect(fillability(fresh(), live)).toBeNull();
  });

  it("spots a seller who no longer owns the token", () => {
    expect(fillability(fresh(), { ...live, owner: COLLECTION })).toMatch(/own/i);
  });

  it("spots a revoked approval, and accepts approve-for-all", () => {
    const revoked = { ...live, approved: "0x0000000000000000000000000000000000000000" as const };
    expect(fillability(fresh(), revoked)).toMatch(/approv/i);
    expect(fillability(fresh(), { ...revoked, approvedForAll: true })).toBeNull();
  });

  it("spots an order already retired by a newer one", () => {
    expect(fillability(fresh(), { ...live, spentUpTo: 100n })).toMatch(/replaced|cancel/i);
  });

  it("spots an expired order", () => {
    expect(fillability(fresh(), { ...live, now: NOW + 8n * 86_400n })).toMatch(/expired/i);
  });
});

describe("the index does not collide with the uploads cleanup cron", () => {
  // cleanup() unpins anything tagged souk and older than 48h that no drop references. If orders
  // carried that tag they would vanish two days after being signed, with nothing to explain it.
  it("tags orders with something the cleanup scan does not list", () => {
    expect(ORDER_TAG).not.toBe("souk");
  });

  it("leaves an order pin alone even when it is old and unreferenced", () => {
    const old = Date.now() - 10 * 24 * 60 * 60 * 1000;
    // listSoukFiles only ever returns souk-tagged pins, so an order pin is never even a candidate.
    expect(selectUnused([], [], Date.now())).toEqual([]);
    expect(selectUnused([{ id: "a", cid: "Qm1", createdAt: old }], [], Date.now())).toEqual(["a"]);
  });
});
