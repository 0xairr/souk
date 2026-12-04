import { describe, expect, it, vi } from "vitest";
import { decodeAbiParameters, decodeFunctionData, erc721Abi, keccak256, parseEther, toBytes, zeroHash } from "viem";
import { PLAN_ACTIONS, PlanInputError, bawCommand, buildListTx, plan, RISK_WARNING } from "@/lib/plan";
import type { ReaderCtx } from "@/lib/chain";

const FROM = "0x00000000000000000000000000000000000000f1";
const MARKET = "0x00000000000000000000000000000000000000aa";
const RELAY = "0xdb514d1a00662fda0dc531a4cf69cd908b7e84a9";

/** A context whose chain calls fail the test: validation must reject before touching the chain. */
const noChain = {
  client: new Proxy({}, { get: () => vi.fn(() => { throw new Error("chain must not be called"); }) }),
  market: MARKET,
  launchpad: "0x00000000000000000000000000000000000000bb",
  registry: "0x60b9262456de011f7d15a54cdd8c48baaa8b022f",
  verified: [{ address: RELAY, name: "Relay" }],
  hiddenDrops: new Set<string>(),
} as unknown as ReaderCtx;

describe("buildListTx", () => {
  it("is safeTransferFrom(from, market, id, LIST(price, labelhash)) to the collection", () => {
    const tx = buildListTx(MARKET, { from: FROM, collection: RELAY, tokenId: 714n, price: parseEther("0.01"), reservedFor: "bob" });
    expect(tx.to).toBe(RELAY);
    expect(tx.value).toBe("0");
    const call = decodeFunctionData({ abi: erc721Abi, data: tx.inputData });
    expect(call.functionName).toBe("safeTransferFrom");
    const [from, to, id] = call.args as readonly [string, string, bigint, ...unknown[]];
    expect([from.toLowerCase(), to.toLowerCase(), id]).toEqual([FROM, MARKET, 714n]);
    const [action, price, reserved] = decodeAbiParameters(
      [{ type: "uint8" }, { type: "uint256" }, { type: "bytes32" }],
      call.args[3] as `0x${string}`,
    );
    expect([action, price, reserved]).toEqual([1, parseEther("0.01"), keccak256(toBytes("bob"))]);
  });

  it("uses a zero labelhash for a public listing", () => {
    const tx = buildListTx(MARKET, { from: FROM, collection: RELAY, tokenId: 1n, price: 1n });
    const call = decodeFunctionData({ abi: erc721Abi, data: tx.inputData });
    expect(
      decodeAbiParameters([{ type: "uint8" }, { type: "uint256" }, { type: "bytes32" }], call.args[3] as `0x${string}`)[2],
    ).toBe(zeroHash);
  });
});

describe("bawCommand", () => {
  it("matches the exact baw preview format", () => {
    expect(bawCommand(FROM, { to: RELAY, value: "10", inputData: "0xabcd" })).toBe(
      `baw contract-call preview --binanceChainId 56 --from ${FROM} --to ${RELAY} --value 10 --inputData 0xabcd --json`,
    );
  });
});

describe("plan input checks (before any chain call)", () => {
  const q = (o: Record<string, string>) => new URLSearchParams(o);

  it("knows all seventeen actions", () => {
    expect(PLAN_ACTIONS).toHaveLength(17);
    expect(PLAN_ACTIONS).toContain("chest-mint");
    expect(PLAN_ACTIONS).toContain("chest-claim");
    expect(PLAN_ACTIONS).toContain("mint-reserve");
    expect(PLAN_ACTIONS).toContain("reveal");
  });

  it("checks reveal art before touching the chain", async () => {
    const drop = "0x" + "d".repeat(40);
    for (const art of [
      { image: "https://evil.example/x.png", imageExt: "", perTokenImage: "false" },
      { image: "ipfs://folder-no-slash", imageExt: ".png", perTokenImage: "true" },
      { image: "ipfs://bafy/", imageExt: "png", perTokenImage: "true" },
      { image: "ipfs://bafy", imageExt: ".png", perTokenImage: "false" },
      { image: 'ipfs://bad"quote', imageExt: "", perTokenImage: "false" },
    ]) {
      await expect(plan(noChain, "reveal", q({ from: FROM, drop, ...art }))).rejects.toThrow(/reveal needs image/);
    }
  });

  it("rejects a zero price", async () => {
    const r = await plan(noChain, "list", q({ from: FROM, collection: RELAY, tokenId: "714", price: "0" }));
    expect(r).toMatchObject({ ok: false, code: "BAD_PRICE" });
  });

  it("rejects offers longer than 30 days", async () => {
    const r = await plan(noChain, "offer", q({ from: FROM, collection: RELAY, tokenId: "1", amount: "0.01", days: "31" }));
    expect(r).toMatchObject({ ok: false, code: "BAD_DAYS" });
  });

  it("throws PlanInputError (HTTP 400) for malformed params and unknown actions", async () => {
    await expect(plan(noChain, "list", q({ from: "nope", collection: RELAY, tokenId: "1", price: "1" }))).rejects.toThrow(PlanInputError);
    await expect(plan(noChain, "list", q({ from: FROM, collection: RELAY, tokenId: "x", price: "1" }))).rejects.toThrow(PlanInputError);
    await expect(plan(noChain, "list", q({ from: FROM, collection: RELAY, tokenId: "1", price: "abc" }))).rejects.toThrow(PlanInputError);
    await expect(plan(noChain, "launch-rocket", q({ from: FROM }))).rejects.toThrow(PlanInputError);
  });

  it("exports the risk warning text the pages reuse", () => {
    expect(RISK_WARNING).toBe("NFT prices can go to zero. Souk doesn't vet unverified collections and promises no returns.");
  });
});
