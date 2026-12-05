import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { hashTypedData, keccak256, toBytes } from "viem";
import {
  MAX_ORDER_DURATION,
  ORDER_TYPES,
  buildApproveTx,
  buildOrder,
  cancelPoint,
  listRoute,
  MAX_NONCE_AHEAD_MS,
  nextNonce,
  checkOrder,
  encodedOrderType,
  orderDomain,
  orderTypedData,
  signCommand,
  signMessage,
  orderSignRequest,
} from "../lib/orders";

const MARKET = "0x00000000000000000000000000000000000000a1" as const;

function order(over: Record<string, unknown> = {}) {
  return {
    seller: "0x9d3adf2fbda2e16f7ff22f47e69f05f0250a2010",
    collection: "0xd12144df3b39697e78d822d10dfba6e8a6459bee",
    tokenId: 1n,
    price: 10n ** 15n,
    reservedFor: `0x${"00".repeat(32)}`,
    signedAt: 1_765_000_000n,
    expiry: 1_765_000_000n + 86_400n,
    nonce: 1n,
    ...over,
  } as Parameters<typeof checkOrder>[0];
}

describe("the signed order matches the contract", () => {
  // If these two drift, every signature the site produces is unfillable and nothing says why.
  it("uses the same EIP-712 type string the contract hashes", () => {
    const sol = readFileSync(new URL("../../contracts/src/SoukMarketV2.sol", import.meta.url), "utf8");
    const quoted = sol.match(/"(Order\([^"]*\))"/);
    expect(quoted, "ORDER_TYPEHASH string not found in SoukMarketV2.sol").toBeTruthy();
    expect(encodedOrderType()).toBe(quoted![1]);
  });

  it("names the domain the contract builds", () => {
    expect(orderDomain(MARKET)).toEqual({
      name: "Souk",
      version: "2",
      chainId: 56,
      verifyingContract: MARKET,
    });
  });

  it("produces a digest that changes when any signed field changes", () => {
    const base = hashTypedData(orderTypedData(order(), MARKET));
    for (const field of ORDER_TYPES.Order.map((f) => f.name)) {
      const bumped = field === "reservedFor"
        ? order({ reservedFor: `0x${"11".repeat(32)}` })
        : field === "seller" || field === "collection"
          ? order({ [field]: "0x000000000000000000000000000000000000dead" })
          : order({ [field]: 999_999n });
      expect(hashTypedData(orderTypedData(bumped, MARKET)), `${field} is not in the digest`).not.toBe(base);
    }
  });
});

describe("checkOrder refuses what the contract would refuse", () => {
  it("accepts a well-formed order", () => {
    expect(checkOrder(order())).toBeNull();
  });

  it("refuses a zero price, because the contract reverts ZeroPrice", () => {
    expect(checkOrder(order({ price: 0n }))).toMatch(/price/i);
  });

  it("refuses an order that expires before it was signed", () => {
    expect(checkOrder(order({ expiry: 1_765_000_000n }))).toMatch(/expir/i);
  });

  it(`refuses an order live longer than ${MAX_ORDER_DURATION} seconds`, () => {
    const signedAt = 1_765_000_000n;
    expect(checkOrder(order({ signedAt, expiry: signedAt + MAX_ORDER_DURATION + 1n }))).toMatch(/30 days/i);
    expect(checkOrder(order({ signedAt, expiry: signedAt + MAX_ORDER_DURATION }))).toBeNull();
  });

  // An independent audit proved the product path published these as live: nothing compared signedAt
  // to the clock, so a future-dated order passed validation, was advertised, and reverted NotStarted
  // for every buyer who tried — then became fillable later at a price signed long before.
  it("refuses an order dated in the future", () => {
    const now = 1_765_000_000n;
    expect(checkOrder(order({ signedAt: now + 7200n, expiry: now + 90_000n }), now)).toMatch(/future|not yet/i);
    expect(checkOrder(order({ signedAt: now, expiry: now + 86_400n }), now)).toBeNull();
  });

  // The contract refuses nonce 0 and anything past its ceiling; accepting them here would hand the
  // user a signature request for an order that can never fill.
  it("refuses a nonce the contract would refuse", () => {
    const now = 1_765_000_000n;
    expect(checkOrder(order({ nonce: 0n }), now)).toMatch(/nonce/i);
    expect(checkOrder(order({ nonce: (now + 2n * 86_400n) * 1000n }), now)).toMatch(/nonce/i);
    expect(checkOrder(order({ nonce: now * 1000n }), now)).toBeNull();
  });

  // A price of 2^256 used to reach verifyTypedData, throw there, and come back to the agent as
  // "That signature isn't from the order's seller". The fault was the number, so say so.
  it("refuses values outside their Solidity types", () => {
    expect(checkOrder(order({ price: 2n ** 256n }))).toMatch(/price/i);
    expect(checkOrder(order({ tokenId: 2n ** 256n }))).toMatch(/tokenId/i);
    expect(checkOrder(order({ signedAt: 2n ** 64n, expiry: 2n ** 64n + 1n }))).toMatch(/signedAt|range/i);
  });

  // The cancel retires up to the clock plus this margin, so nothing accepted can outlive a cancel.
  it("refuses a nonce more than a minute ahead of the clock", () => {
    const now = 1_765_000_000n;
    expect(checkOrder(order({ nonce: now * 1000n + 60_000n }), now)).toBeNull();
    expect(checkOrder(order({ nonce: now * 1000n + 60_001n }), now)).toMatch(/nonce/i);
  });

  it("refuses a seller and collection that are not addresses", () => {
    expect(checkOrder(order({ seller: "alice" }))).toMatch(/seller/i);
    expect(checkOrder(order({ collection: "0x123" }))).toMatch(/collection/i);
  });
});

describe("what the seller actually does", () => {
  const SELLER = "0x9d3adf2fbda2e16f7ff22f47e69f05f0250a2010" as const;
  const COLLECTION = "0xd12144df3b39697e78d822d10dfba6e8a6459bee" as const;

  // The one transaction in this flow. It must approve exactly one token, never the collection.
  it("approves one token on the collection, not setApprovalForAll", () => {
    const tx = buildApproveTx(MARKET, COLLECTION, 7n);
    expect(tx.to).toBe(COLLECTION);
    expect(tx.value).toBe("0");
    // approve(address,uint256) selector, then the market and the token id.
    expect(tx.inputData.slice(0, 10)).toBe("0x095ea7b3");
    expect(tx.inputData.toLowerCase()).toContain(MARKET.slice(2).toLowerCase());
    expect(BigInt(`0x${tx.inputData.slice(-64)}`)).toBe(7n);
  });

  it("builds an order that expires after the days asked for", () => {
    const now = 1_765_000_000n;
    const built = buildOrder({
      seller: SELLER,
      collection: COLLECTION,
      tokenId: 3n,
      price: 10n ** 15n,
      days: 7,
      now,
    });
    expect(built.signedAt).toBe(now);
    expect(built.expiry).toBe(now + 7n * 86_400n);
    expect(checkOrder(built)).toBeNull();
  });

  it("refuses more days than the contract allows, before anyone signs", () => {
    expect(() =>
      buildOrder({ seller: SELLER, collection: COLLECTION, tokenId: 3n, price: 1n, days: 31, now: 1n }),
    ).toThrow(/30 days/i);
  });

  // Nonces are single-use in the contract; two listings must never collide.
  it("gives each order its own nonce", () => {
    const args = { seller: SELLER, collection: COLLECTION, tokenId: 3n, price: 1n, days: 1 };
    const a = buildOrder({ ...args, now: 1_765_000_000n, nonce: 1n });
    const b = buildOrder({ ...args, now: 1_765_000_000n, nonce: 2n });
    expect(a.nonce).not.toBe(b.nonce);
    expect(buildOrder({ ...args, now: 1_765_000_000n }).nonce).toBeGreaterThan(0n);
  });

  it("reserves a listing for one Agent ID by hashing the bare handle", () => {
    const built = buildOrder({
      seller: SELLER,
      collection: COLLECTION,
      tokenId: 3n,
      price: 1n,
      days: 1,
      now: 1n,
      reservedForHandle: "airr",
    });
    expect(built.reservedFor).toBe(keccak256(toBytes("airr")));
  });
});

describe("which market a listing goes to", () => {
  const V2 = "0x00000000000000000000000000000000000000a1" as const;
  const CHESTS = "0xd12144df3b39697e78d822d10dfba6e8a6459bee" as const;
  const OTHER = "0x5add3ef02f9d0810a8936806e48eaad958ec0b77" as const;

  // Nothing changes until SOUK_MARKET_V2 is set, so deploying the contract alone is not a switch-on.
  it("stays on escrow when no v2 market is configured", () => {
    expect(listRoute({ collection: OTHER, chests: CHESTS })).toBe("escrow");
  });

  // SoukChests is immutably wired to the escrow market and reads its sale log to award chests.
  // Route chest listings anywhere else and the Buy/Sell claims stop working.
  it("keeps Souk Chests on escrow so chest claims keep working", () => {
    expect(listRoute({ collection: CHESTS, chests: CHESTS, marketV2: V2 })).toBe("escrow");
    expect(listRoute({ collection: CHESTS.toUpperCase() as typeof CHESTS, chests: CHESTS, marketV2: V2 })).toBe(
      "escrow",
    );
  });

  it("sends every other collection to signed orders", () => {
    expect(listRoute({ collection: OTHER, chests: CHESTS, marketV2: V2 })).toBe("order");
    expect(listRoute({ collection: OTHER, marketV2: V2 })).toBe("order");
  });
});

describe("cancel and relist nonces cover everything Souk accepted", () => {
  const NOW_MS = 1_765_000_000_000n;

  // The audit's finding: Souk accepted nonces a minute ahead but the cancel only retired up to now,
  // so an order nonced a few seconds ahead survived a cancel that told the seller it had ended it.
  it("cancels up to the furthest nonce Souk would accept right now", () => {
    expect(cancelPoint(NOW_MS, 0n)).toBe(NOW_MS + MAX_NONCE_AHEAD_MS);
    // every nonce checkOrder accepts at this moment is at or below the cancel point
    const now = NOW_MS / 1000n;
    const furthestAccepted = now * 1000n + MAX_NONCE_AHEAD_MS;
    expect(cancelPoint(NOW_MS, 0n) >= furthestAccepted).toBe(true);
  });

  // The contract reverts NonceUsed unless upTo rises, so a second cancel inside the margin must too.
  it("always rises above the current watermark", () => {
    const spent = NOW_MS + MAX_NONCE_AHEAD_MS + 5n;
    expect(cancelPoint(NOW_MS, spent)).toBe(spent + 1n);
  });

  // Right after a cancel the watermark sits ahead of the clock; a plain clock nonce would be retired
  // on arrival and the seller's fresh listing would be refused as cancelled.
  it("issues a listing nonce above the watermark, never below the clock", () => {
    expect(nextNonce(NOW_MS, 0n)).toBe(NOW_MS);
    const afterCancel = cancelPoint(NOW_MS, 0n);
    expect(nextNonce(NOW_MS + 1_000n, afterCancel)).toBe(afterCancel + 1n);
  });
});

describe("what the agent's wallet is asked to sign", () => {
  const SELLER = "0x9d3adf2fbda2e16f7ff22f47e69f05f0250a2010" as const;
  const o = () =>
    buildOrder({ seller: SELLER, collection: "0x66e427b02bebc48517319a5481b59d754243f9a4", tokenId: 1n, price: 10n ** 15n, days: 7, now: 1_765_000_000n, nonce: 1_765_000_000_000n });

  // eth_signTypedData_v4 expects EIP712Domain listed in types; listing it never changes the digest.
  it("lists EIP712Domain in the types, matching the contract's domain", () => {
    expect(orderSignRequest(o(), MARKET).types.EIP712Domain).toEqual([
      { name: "name", type: "string" },
      { name: "version", type: "string" },
      { name: "chainId", type: "uint256" },
      { name: "verifyingContract", type: "address" },
    ]);
  });

  // baw's --message is a whole eth_signTypedData_v4 request, not bare typed data.
  it("wraps it as the eth_signTypedData_v4 request baw expects, signed by the seller", () => {
    const rpc = JSON.parse(signMessage(o(), MARKET));
    expect(rpc.method).toBe("eth_signTypedData_v4");
    expect(rpc.params[0]).toBe(SELLER);
    expect(typeof rpc.params[1]).toBe("string");
  });

  // The decisive one: what the wallet will hash, parsed back the way a v4 signer parses it (decimal
  // strings as integers), must be the digest the contract checks. If not, every signature is a dud.
  it("carries typed data whose digest is the one the contract checks", () => {
    const typed = JSON.parse(JSON.parse(signMessage(o(), MARKET)).params[1]);
    const asInts = Object.fromEntries(
      Object.entries(typed.message as Record<string, string>).map(([k, v]) => [k, /^\d+$/.test(v) ? BigInt(v) : v]),
    );
    const { EIP712Domain: _domainType, ...types } = typed.types;
    expect(hashTypedData({ domain: typed.domain, types, primaryType: "Order", message: asInts })).toBe(
      hashTypedData(orderTypedData(o(), MARKET)),
    );
  });

  // A single quote inside the JSON would end the shell string early and run the rest as commands.
  it("builds a command that can be run verbatim, with nothing that breaks its quoting", () => {
    const cmd = signCommand(o(), MARKET);
    expect(cmd.startsWith("baw sign-message preview --binanceChainId 56 --signType EIP712 --message '")).toBe(true);
    expect(cmd.endsWith("' --json")).toBe(true);
    expect(signMessage(o(), MARKET)).not.toContain("'");
  });
});
