import { beforeAll, describe, expect, it } from "vitest";
import { decodeFunctionData, zeroAddress, zeroHash, type Address } from "viem";
import { soukMarketAbi, soukMarketV2Abi } from "@/lib/abi";
import { MAX_NONCE_AHEAD_MS } from "@/lib/orders";
import { plan } from "@/lib/plan";
import type { ReaderCtx } from "@/lib/chain";

const ESCROW = "0xf6e40c38adc92b76c62806773e8526d0af5fa502" as Address;
const V2 = "0xb410bd24dffebe674a4a375ccf2b74eeced7bbc9" as Address;
const CHESTS = "0xd12144df3b39697e78d822d10dfba6e8a6459bee" as Address;
const COLL = "0x5add3ef02f9d0810a8936806e48eaad958ec0b77" as Address;
const SELLER = "0x9d3adf2fbda2e16f7ff22f47e69f05f0250a2010" as Address;

beforeAll(() => {
  process.env.SOUK_MARKET = ESCROW;
  process.env.SOUK_LAUNCHPAD = "0x26f74fcf8d58685d88f660b7c839b11a86c054ee";
  process.env.SOUK_CHESTS = CHESTS;
  process.env.NEXT_PUBLIC_SITE_URL = "https://soukagent.xyz";
  delete process.env.PINATA_JWT; // no order index at all: cancel and set-price must not need one
});

/**
 * A chain where `escrowSeller` holds the escrow listing for every token (zero = not listed there), and
 * where SoukMarketV2 is or isn't already approved for the token.
 */
function ctxWith(escrowSeller: Address, v2Approved = false): ReaderCtx {
  const client = {
    getBlock: async () => ({ timestamp: BigInt(Math.floor(Date.now() / 1000)) }),
    call: async () => ({ data: "0x" }),
    readContract: async ({ functionName }: { functionName: string }) => {
      if (functionName === "getListing") return { seller: escrowSeller, reservedFor: zeroHash, price: 10n ** 15n };
      if (functionName === "spentUpTo") return 0n;
      if (functionName === "ownerOf") return SELLER;
      if (functionName === "getApproved") return v2Approved ? V2 : zeroAddress;
      if (functionName === "isApprovedForAll") return false;
      throw new Error(`unexpected read ${functionName}`);
    },
  };
  return {
    client: client as unknown as ReaderCtx["client"],
    market: ESCROW,
    marketV2: V2,
    launchpad: "0x26f74fcf8d58685d88f660b7c839b11a86c054ee",
    registry: "0x60b9262456de011f7d15a54cdd8c48baaa8b022f",
    verified: [{ address: COLL, name: "Test Collection" }],
    hiddenDrops: new Set(),
    chests: CHESTS,
  };
}

const q = (o: Record<string, string>) => new URLSearchParams({ from: SELLER, ...o });

describe("cancel and set-price decide from the chain, never the order index", () => {
  // A background review caught this: when the index lookup failed, cancel fell through to the
  // escrow market, which answered "not listed" while the seller's signed order stayed fillable.
  it("cancels a signed listing through cancelOrdersUpTo, with no index to consult", async () => {
    const before = BigInt(Date.now());
    const r = await plan(ctxWith(zeroAddress), "cancel", q({ collection: COLL, tokenId: "7" }));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.tx!.to.toLowerCase()).toBe(V2);
    const call = decodeFunctionData({ abi: soukMarketV2Abi, data: r.tx!.inputData });
    expect(call.functionName).toBe("cancelOrdersUpTo");
    const [collection, tokenId, upTo] = call.args as [Address, bigint, bigint];
    expect(collection.toLowerCase()).toBe(COLL);
    expect(tokenId).toBe(7n);
    // past every nonce Souk would have accepted for this token
    expect(upTo >= before + MAX_NONCE_AHEAD_MS).toBe(true);
  });

  it("cancels an escrow listing on the escrow market", async () => {
    const r = await plan(ctxWith(SELLER), "cancel", q({ collection: COLL, tokenId: "7" }));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.tx!.to.toLowerCase()).toBe(ESCROW);
    expect(decodeFunctionData({ abi: soukMarketAbi, data: r.tx!.inputData }).functionName).toBe("cancel");
  });

  it("keeps Souk Chests on the escrow market", async () => {
    const r = await plan(ctxWith(zeroAddress), "cancel", q({ collection: CHESTS, tokenId: "7" }));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.tx!.to.toLowerCase()).toBe(ESCROW);
  });

  it("reprices a signed listing as cancel plus a new order above the cancel point", async () => {
    const r = await plan(ctxWith(zeroAddress), "set-price", q({ collection: COLL, tokenId: "7", price: "0.5" }));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const call = decodeFunctionData({ abi: soukMarketV2Abi, data: r.tx!.inputData });
    expect(call.functionName).toBe("cancelOrdersUpTo");
    const upTo = (call.args as [Address, bigint, bigint])[2];
    expect(r.sign?.message.nonce).toBe((upTo + 1n).toString());
    expect(r.sign?.message.price).toBe((5n * 10n ** 17n).toString());
    expect(r.signCommand).toContain("baw sign-message preview");
  });

  it("reprices an escrow listing with setPrice and asks for no signature", async () => {
    const r = await plan(ctxWith(SELLER), "set-price", q({ collection: COLL, tokenId: "7", price: "0.5" }));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.tx!.to.toLowerCase()).toBe(ESCROW);
    expect(decodeFunctionData({ abi: soukMarketAbi, data: r.tx!.inputData }).functionName).toBe("setPrice");
    expect(r.sign).toBeUndefined();
  });
});

describe("every plan says exactly what to do, in order, to the end", () => {
  // The bug that prompted this: the copy-paste sentence told the agent to "send the transaction with
  // baw contract-call". A signed listing is three steps, so agents sent the approval, said "done" and
  // stopped - the approval landed, no listing was ever created, and the user thought they had listed.
  it("spells out all three steps of a signed listing, ending on the POST that creates it", async () => {
    const r = await plan(ctxWith(zeroAddress), "list", q({ collection: COLL, tokenId: "7", price: "0.01" }));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.tx).toBeDefined(); // the one-token approval
    expect(r.steps).toHaveLength(3);
    expect(r.steps[0]).toMatch(/baw contract-call/);
    expect(r.steps[1]).toMatch(/signCommand/);
    expect(r.steps[2]).toContain("https://soukagent.xyz/api/orders");
    expect(r.steps[2]).toMatch(/not listed until/i);
  });

  // An approval outlives a cancel, so relisting needs no transaction: no gas, and no step to stall on.
  it("skips the approval when the market is already approved for the token", async () => {
    const r = await plan(ctxWith(zeroAddress, true), "list", q({ collection: COLL, tokenId: "7", price: "0.01" }));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.tx).toBeUndefined();
    expect(r.command).toBeUndefined();
    expect(r.steps.some((x) => /contract-call/.test(x))).toBe(false);
    expect(r.steps.at(-1)).toContain("/api/orders");
  });

  it("gives a one-transaction action a single step", async () => {
    const r = await plan(ctxWith(SELLER), "cancel", q({ collection: COLL, tokenId: "7" }));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.steps).toHaveLength(1);
    expect(r.steps[0]).toMatch(/baw contract-call/);
  });

  // set-price's POST races the cancel it depends on; a 409 there means "wait for the cancel", not "fail".
  it("tells a repricing agent to retry the POST once the cancel confirms", async () => {
    const r = await plan(ctxWith(zeroAddress), "set-price", q({ collection: COLL, tokenId: "7", price: "0.5" }));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.steps).toHaveLength(3);
    expect(r.steps[2]).toMatch(/409/);
  });
});

describe("the sentence a person pastes to their agent", () => {
  it("tells the agent to do every step the plan returns, not just send a transaction", async () => {
    const { agentPrompt } = await import("@/lib/prompts");
    const text = agentPrompt("List my NFT", "list", { collection: COLL });
    expect(text).toMatch(/every step/i);
    expect(text).toContain('"steps"');
  });
});
