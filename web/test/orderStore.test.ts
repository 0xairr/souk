import { describe, expect, it } from "vitest";
import { getAddress, hashTypedData, recoverAddress, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { buildOrder, orderTypedData } from "../lib/orders";
import { selectUnused } from "../lib/uploads";
import { ORDER_TAG, canNeverFill, fillability, liveConflict, pickLiveOrder, parseStoredOrder, prunableIds, serializeStoredOrder, verifyOrderSignature } from "../lib/orderStore";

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
    sellerHasAgentId: true,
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

  // fillOrder reverts NoAgentId for a seller without one. The feed used to show those listings anyway,
  // and every buy reverted - against the hackathon's rule that Agent ID is core, not decoration.
  it("spots a seller who holds no Agent ID", () => {
    expect(fillability(fresh(), { ...live, sellerHasAgentId: false })).toMatch(/Agent ID/i);
  });

  it("spots an order that has not started yet, instead of calling it fillable", () => {
    expect(fillability(fresh(), { ...live, now: NOW - 60n })).toMatch(/not .*yet|future/i);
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

describe("pruning only removes orders that can never fill again", () => {
  const other = "0x5add3ef02f9d0810a8936806e48eaad958ec0b77" as const;
  const at = (nonce: bigint, over: Record<string, unknown> = {}) => fresh({ nonce, ...over });
  const q = (spentUpTo: bigint, now = NOW + 60n) => ({
    seller: seller.address,
    collection: COLLECTION,
    tokenId: 1n,
    spentUpTo,
    now,
  });

  // Signing a new order does not void the old one; only a cancel or a fill raises spentUpTo. Deleting
  // a live order's pin would hide an obligation anyone holding its signature could still fill.
  it("keeps an order the chain still considers live", async () => {
    const live = { id: "p1", stored: await signed(at(100n)) };
    expect(prunableIds([live], q(0n))).toEqual([]);
  });

  it("removes orders at or below the watermark, whatever their nonce", async () => {
    const a = { id: "p1", stored: await signed(at(100n)) };
    const b = { id: "p2", stored: await signed(at(300n)) };
    const live = { id: "p3", stored: await signed(at(500n)) };
    expect(prunableIds([a, b, live], q(400n)).sort()).toEqual(["p1", "p2"]);
  });

  // An expired order can never fill again either, and nothing else would ever clear it.
  it("removes orders that have expired", async () => {
    const o = { id: "p1", stored: await signed(at(100n)) };
    expect(prunableIds([o], q(0n, NOW + 8n * 86_400n))).toEqual(["p1"]);
  });

  it("never touches another token or another seller", async () => {
    const otherToken = { id: "t2", stored: await signed(at(100n, { tokenId: 2n })) };
    const otherCollection = { id: "c2", stored: await signed(at(100n, { collection: other })) };
    expect(prunableIds([otherToken, otherCollection], q(999n))).toEqual([]);
  });
});

describe("one live signed listing per seller per token", () => {
  const q = (spentUpTo: bigint, now = NOW + 60n) => ({ spentUpTo, now });

  // The audit's unbounded-growth finding: one approved token let a seller post unlimited live orders,
  // none ever pruned, until real listings fell out of the feed's 500-pin window. It also defeats the
  // malleability clones: a twin shares the original's fields, and the original is live.
  it("refuses a second live order for the same token", async () => {
    const existing = { id: "p1", stored: await signed(fresh({ nonce: 100n })) };
    expect(liveConflict([existing], fresh({ nonce: 200n }), q(0n))).toMatch(/already .*live|cancel/i);
  });

  it("refuses posting the same order twice", async () => {
    const existing = { id: "p1", stored: await signed(fresh({ nonce: 100n })) };
    expect(liveConflict([existing], fresh({ nonce: 100n }), q(0n))).toMatch(/already listed/i);
  });

  it("allows a new order once the old one is cancelled on-chain", async () => {
    const existing = { id: "p1", stored: await signed(fresh({ nonce: 100n })) };
    expect(liveConflict([existing], fresh({ nonce: 200n }), q(150n))).toBeNull();
  });

  it("allows a new order once the old one has expired", async () => {
    const existing = { id: "p1", stored: await signed(fresh({ nonce: 100n })) };
    expect(liveConflict([existing], fresh({ nonce: 200n, now: NOW + 8n * 86_400n }), q(0n, NOW + 8n * 86_400n + 60n))).toBeNull();
  });

  it("is not blocked by a different token", async () => {
    const existing = { id: "p1", stored: await signed(fresh({ nonce: 100n, tokenId: 2n })) };
    expect(liveConflict([existing], fresh({ nonce: 200n }), q(0n))).toBeNull();
  });
});

describe("choosing which order a buyer should fill", () => {
  it("picks the newest order that is actually fillable", async () => {
    const a = { id: "a", stored: await signed(fresh({ nonce: 100n, price: 5n })) };
    const b = { id: "b", stored: await signed(fresh({ nonce: 200n, price: 9n })) };
    expect(pickLiveOrder([a, b], seller.address, 0n, NOW + 60n)?.order.nonce).toBe(200n);
  });

  it("skips orders the chain has retired", async () => {
    const retired = { id: "a", stored: await signed(fresh({ nonce: 100n })) };
    const live = { id: "b", stored: await signed(fresh({ nonce: 200n })) };
    expect(pickLiveOrder([retired, live], seller.address, 150n, NOW + 60n)?.order.nonce).toBe(200n);
    expect(pickLiveOrder([retired], seller.address, 150n, NOW + 60n)).toBeNull();
  });

  it("skips expired and not-yet-started orders", async () => {
    const o = { id: "a", stored: await signed(fresh({ nonce: 100n })) };
    expect(pickLiveOrder([o], seller.address, 0n, NOW + 8n * 86_400n)).toBeNull();
    expect(pickLiveOrder([o], seller.address, 0n, NOW - 60n)).toBeNull();
  });

  // A review caught the plan API reading the BUYER's watermark and choosing among every seller's pins.
  // A previous owner's stale pin with a higher nonce then beat the current owner's real listing, the
  // fill simulated as NotOwner, and nobody could buy the real listing at all.
  it("only considers the seller it is asked about", async () => {
    const formerOwner = privateKeyToAccount(
      "0x8b3a350cf5c34c9194ca85829a2df0ec3153be0318b5e2d3348e872092edffba" as Hex,
    );
    const staleOrder = buildOrder({
      seller: formerOwner.address,
      collection: COLLECTION,
      tokenId: 1n,
      price: 1n,
      days: 7,
      now: NOW,
      nonce: 999n,
    });
    const stale = {
      id: "old",
      stored: { order: staleOrder, signature: await formerOwner.signTypedData(orderTypedData(staleOrder, MARKET)) },
    };
    const current = { id: "now", stored: await signed(fresh({ nonce: 100n })) };
    expect(pickLiveOrder([stale, current], seller.address, 0n, NOW + 60n)?.order.seller).toBe(
      seller.address.toLowerCase(),
    );
    expect(pickLiveOrder([stale], seller.address, 0n, NOW + 60n)).toBeNull();
  });

  it("has nothing to pick from an empty index", () => {
    expect(pickLiveOrder([], seller.address, 0n, NOW)).toBeNull();
  });
});

describe("signatures must be in the one form the contract accepts", () => {
  const N = 0xfffffffffffffffffffffffffffffffebaaedce6af48a03bbfd25e8cd0364141n;
  const split = (sig: string) => ({ r: sig.slice(2, 66), s: BigInt(`0x${sig.slice(66, 130)}`), v: parseInt(sig.slice(130), 16) });
  const join = (r: string, s: bigint, v: number) =>
    `0x${r}${s.toString(16).padStart(64, "0")}${v.toString(16).padStart(2, "0")}` as Hex;

  // An independent audit proved this. viem's verifyTypedData accepts a high-s or v=0/1 signature,
  // the contract's ECDSA.recover rejects it. GET /api/orders publishes every signature, so anyone
  // could post mutated clones of a listing they do not own: same fields, new IPFS file, a duplicate
  // row on the feed that reverts for whoever tries to buy it, and never pruned.
  it("refuses the high-s twin of a valid signature", async () => {
    const good = await signed();
    const { r, s, v } = split(good.signature);
    const twin = { ...good, signature: join(r, N - s, v === 27 ? 28 : 27) };
    await expect(verifyOrderSignature(twin.order, twin.signature, MARKET)).resolves.toBe(true); // the hole
    expect(() => parseStoredOrder(serializeStoredOrder(twin))).toThrow(/signature/i);
  });

  // baw returns the recovery id as 0/1, and an agent gluing it on as v produces exactly this. It is
  // the same signature, not a twin, so it normalises to the one form the contract accepts.
  it("normalises v of 0 or 1 to 27 or 28", async () => {
    const good = await signed();
    const { r, s, v } = split(good.signature);
    const back = parseStoredOrder(serializeStoredOrder({ ...good, signature: join(r, s, v - 27) }));
    expect(back.signature).toBe(good.signature);
  });

  it("still refuses a recovery byte that is neither 0/1 nor 27/28", async () => {
    const good = await signed();
    const { r, s } = split(good.signature);
    expect(() => parseStoredOrder(serializeStoredOrder({ ...good, signature: join(r, s, 5) }))).toThrow(/signature/i);
  });

  it("still accepts the canonical signature", async () => {
    const good = await signed();
    expect(parseStoredOrder(serializeStoredOrder(good)).signature).toBe(good.signature);
  });
});

describe("parsing normalises and bounds what it is given", () => {
  // A checksummed seller signs and verifies fine, but every lookup is lowercase, so the pin was
  // visible on the feed and invisible to the buy plan: a listing Souk itself said wasn't listed.
  it("lowercases seller and collection", async () => {
    const good = await signed();
    const raw = serializeStoredOrder(good) as { order: Record<string, string> };
    raw.order.seller = getAddress(seller.address); // EIP-55 checksummed
    raw.order.collection = getAddress(COLLECTION);
    const back = parseStoredOrder(raw);
    expect(back.order.seller).toBe(seller.address.toLowerCase());
    expect(back.order.collection).toBe(COLLECTION);
  });

  // BigInt on a 4,000,000-digit string blocked the event loop for ~0.9s, before any authentication.
  it("refuses a number longer than a uint256 can be, without parsing it", async () => {
    const raw = serializeStoredOrder(await signed()) as { order: Record<string, string> };
    raw.order.price = "9".repeat(79);
    expect(() => parseStoredOrder(raw)).toThrow(/price/i);
  });
});

describe("accepts what baw sign-message actually returns", () => {
  // Captured from the real thing: baw signed this order for airr against the deployed SoukMarketV2,
  // and baw returned r||s with no 0x and the recovery id as a separate "00". On mainnet the deployed
  // contract's hashOrder recovered it to airr, and a real holder's simulated purchase passed every
  // check up to the reservation lock - this order is reserved for a name no handle can have.
  const MARKET_V2 = "0xb410bd24dffeBe674a4a375Ccf2B74EECed7bbC9" as const;
  const BAW_ORDER = {
    seller: "0x9d3adf2fbda2e16f7ff22f47e69f05f0250a2010",
    collection: "0x66e427b02bebc48517319a5481b59d754243f9a4",
    tokenId: "1",
    price: "1000000000000000",
    reservedFor: "0xcb0c3c9e9a990cda0d2fb77c046025ba0a4e05bae56853d4cff19081dcd7efb2",
    signedAt: "1796450934",
    expiry: "1796537334",
    nonce: "1796450934049",
  };
  const BAW_SIGNATURE =
    "f252cc7505248675913d501ae592350d11aa149ebdb50c71b2daa7c642d707bb42c614eab781beaaaab245b814c89ca242cef3c847ac8b5ea10e36489a22cff8";

  it("takes baw's signature and signatureRecovery exactly as returned", async () => {
    const back = parseStoredOrder({ order: BAW_ORDER, signature: BAW_SIGNATURE, signatureRecovery: "00" });
    expect(back.signature).toBe(`0x${BAW_SIGNATURE}1b`);
    await expect(verifyOrderSignature(back.order, back.signature, MARKET_V2)).resolves.toBe(true);
  });

  it("takes it with a 0x prefix too", () => {
    const back = parseStoredOrder({ order: BAW_ORDER, signature: `0x${BAW_SIGNATURE}`, signatureRecovery: "00" });
    expect(back.signature).toBe(`0x${BAW_SIGNATURE}1b`);
  });

  it("refuses r||s with no recovery id, since it can't be completed", () => {
    expect(() => parseStoredOrder({ order: BAW_ORDER, signature: BAW_SIGNATURE })).toThrow(/signatureRecovery/i);
  });

  it("refuses a recovery id other than 0 or 1", () => {
    expect(() => parseStoredOrder({ order: BAW_ORDER, signature: BAW_SIGNATURE, signatureRecovery: "02" })).toThrow(
      /signatureRecovery/i,
    );
  });
});

describe("which pins the feed may delete while reading", () => {
  // Found in the live test: a cancelled order's pin stayed stored, and so would every sold one, since
  // the buyer, not the seller, relists. Pins the chain can never fill again may go; nothing else may.
  it("may delete a pin the chain has retired", () => {
    expect(canNeverFill(fresh({ nonce: 100n }), 100n, NOW + 60n)).toBe(true);
  });

  it("may delete an expired pin", () => {
    expect(canNeverFill(fresh({ nonce: 100n }), 0n, NOW + 8n * 86_400n)).toBe(true);
  });

  // An order whose approval lapsed, or whose seller sold the token, is unfillable today but can fill
  // again if the approval comes back. Deleting it would hide a live obligation.
  it("keeps a pin that is only unfillable for now", () => {
    expect(canNeverFill(fresh({ nonce: 100n }), 0n, NOW + 60n)).toBe(false);
  });
});
