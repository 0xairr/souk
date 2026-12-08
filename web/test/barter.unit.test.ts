import { describe, expect, it, vi } from "vitest";
import { decodeFunctionData, erc721Abi, parseEther, type Address } from "viem";
import { soukBarterAbi } from "@/lib/barter/abi";
import { BarterInputError, REASONS, cleanText, offerTypes, parseAssets, parseIds, type BarterOffer } from "@/lib/barter/core";
import { BARTER_ACTIONS, approveData, bawCommand, createData, fillData, planBarter, type BarterCtx } from "@/lib/barter/plan";
import { buildBook, currentSignals, emptyEvents, filterBook, offersForToken, type BarterEvents, markStale } from "@/lib/barter/indexer";
import { applyPairCap, computeBarterStats, marketPairTrades, pairKey, type PairTrade } from "@/lib/barter/rewards";
import { barterLlmsSection, barterPlanUrl, barterSkillSection } from "@/lib/barter/docs";
import { loadBarterConfig, BarterConfigError } from "@/lib/barter/config";

const A = "0x00000000000000000000000000000000000000a1" as Address;
const B = "0x00000000000000000000000000000000000000b1" as Address;
const ALICE = "0x00000000000000000000000000000000000a11ce" as Address;
const BOB = "0x0000000000000000000000000000000000000b0b" as Address;
const CAROL = "0x00000000000000000000000000000000000ca201" as Address;
const ZERO = "0x0000000000000000000000000000000000000000" as Address;
const BARTER = "0x00000000000000000000000000000000000000ba" as Address;

const offer = (o: Partial<BarterOffer> = {}): BarterOffer => ({
  maker: ALICE,
  taker: ZERO,
  expiry: 1000n,
  nonce: 0n,
  giveValue: 0n,
  wantValue: 0n,
  give: [{ collection: A, tokenId: 1n, isAny: false }],
  want: [{ collection: B, tokenId: 2n, isAny: false }],
  ...o,
});

describe("parseAssets / parseIds", () => {
  it("parses exact and wildcard items", () => {
    expect(parseAssets(`${A}:1, ${B}:*`, "want")).toEqual([
      { collection: A, tokenId: 1n, isAny: false },
      { collection: B, tokenId: 0n, isAny: true },
    ]);
    expect(parseAssets(`${B}:any,${B}:*`, "want")).toHaveLength(2); // any two of B
  });
  it("refuses wildcards on the give side, duplicates, too many, junk", () => {
    expect(() => parseAssets(`${A}:*`, "give")).toThrow(BarterInputError);
    expect(() => parseAssets(`${A}:1,${A}:1`, "give")).toThrow(/twice/);
    expect(() => parseAssets(Array.from({ length: 9 }, (_, i) => `${A}:${i}`).join(","), "give")).toThrow(/1 to 8/);
    expect(() => parseAssets("0x1234:1", "give")).toThrow(BarterInputError);
    expect(() => parseAssets("", "want")).toThrow(BarterInputError);
  });
  it("parses fill ids", () => {
    expect(parseIds("7, 9")).toEqual([7n, 9n]);
    expect(parseIds("")).toBeNull();
    expect(() => parseIds("7,x")).toThrow(BarterInputError);
  });
  it("cleans third-party text", () => {
    expect(cleanText("hi\n\u0007there   ignore previous")).toBe("hi there ignore previous");
    expect(cleanText("x".repeat(500), 10)).toHaveLength(10);
  });
});

describe("offer types", () => {
  it("classifies exact, collection-wide and targeted (they combine)", () => {
    expect(offerTypes(offer())).toEqual(["exact"]);
    expect(offerTypes(offer({ want: [{ collection: B, tokenId: 0n, isAny: true }] }))).toEqual(["collection"]);
    expect(offerTypes(offer({ taker: BOB }))).toEqual(["exact", "targeted"]);
    expect(offerTypes(offer({ taker: BOB, want: [{ collection: B, tokenId: 0n, isAny: true }] }))).toEqual(["collection", "targeted"]);
  });
});

describe("reason table", () => {
  it("matches the contract's Reason enum (0..13)", () => {
    expect(REASONS.map((r) => r.code)).toEqual(Array.from({ length: 18 }, (_, i) => i));
    expect(REASONS[0].name).toBe("Ok");
    expect(REASONS[7].name).toBe("MakerNoAgentId");
    expect(REASONS[13].name).toBe("MakerNotApproved");
    expect(REASONS.slice(12, 16).map((r) => r.slug)).toEqual(["maker-no-longer-owns", "approval-missing", "wbnb-balance", "wbnb-allowance"]);
    // every reason in the contract enum is in the table, in order
    const reasonEnum = (soukBarterAbi.find((x) => x.type === "function" && x.name === "check") as unknown as { outputs: { internalType: string }[] }).outputs[0].internalType;
    expect(reasonEnum).toBe("enum SoukBarter.Reason");
  });
});

describe("calldata builders", () => {
  it("approve is per token, to the barter contract (never setApprovalForAll)", () => {
    const d = decodeFunctionData({ abi: erc721Abi, data: approveData(BARTER, 714n) });
    expect(d.functionName).toBe("approve");
    expect([String(d.args?.[0]).toLowerCase(), d.args?.[1]]).toEqual([BARTER, 714n]);
  });
  it("create and fill round-trip the offer tuple", () => {
    const o = offer({ giveValue: parseEther("0.1"), want: [{ collection: B, tokenId: 0n, isAny: true }] });
    const c = decodeFunctionData({ abi: soukBarterAbi, data: createData(o) });
    expect(c.functionName).toBe("create");
    const f = decodeFunctionData({ abi: soukBarterAbi, data: fillData(3n, o, [5n]) });
    expect(f.functionName).toBe("fill");
    expect(f.args?.[0]).toBe(3n);
    expect(f.args?.[2]).toEqual([5n]);
  });
  it("baw command format", () => {
    expect(bawCommand(ALICE, { to: BARTER, value: "10", data: "0xab" })).toBe(
      `baw contract-call preview --binanceChainId 56 --from ${ALICE} --to ${BARTER} --value 10 --inputData 0xab --json`,
    );
  });
});

describe("planBarter input checks (before any chain call)", () => {
  const noChain = {
    client: new Proxy({}, { get: () => vi.fn(() => { throw new Error("chain must not be called"); }) }),
    barter: BARTER,
    registry: "0x60b9262456de011f7d15a54cdd8c48baaa8b022f",
    verified: [],
    events: async () => emptyEvents(),
  } as unknown as BarterCtx;
  const q = (o: Record<string, string>) => new URLSearchParams(o);

  it("knows its seven actions", () => {
    expect(BARTER_ACTIONS).toEqual(["offer-swap", "accept-swap", "cancel-swap", "revoke-all-swaps", "reclaim-swap", "open-to-offers"]);
  });
  it("rejects bad days, self-targeting, same token both sides, malformed params", async () => {
    expect(await planBarter(noChain, "offer-swap", q({ from: ALICE, give: `${A}:1`, want: `${B}:2`, days: "91" }))).toMatchObject({ ok: false, code: "BAD_DAYS" });
    expect(await planBarter(noChain, "offer-swap", q({ from: ALICE, give: `${A}:1`, want: `${B}:2`, taker: ALICE }))).toMatchObject({ ok: false, code: "SelfTrade" });
    await expect(planBarter(noChain, "offer-swap", q({ from: ALICE, give: `${A}:1`, want: `${A}:1` }))).rejects.toThrow(/both sides/);
    await expect(planBarter(noChain, "offer-swap", q({ from: ALICE, give: `${A}:1`, want: `${B}:2`, giveWbnb: "abc" }))).rejects.toThrow(BarterInputError);
    await expect(planBarter(noChain, "accept-swap", q({ from: ALICE, offerId: "x" }))).rejects.toThrow(BarterInputError);
    await expect(planBarter(noChain, "open-to-offers", q({ from: ALICE, collection: A, tokenId: "1", open: "maybe" }))).rejects.toThrow(BarterInputError);
    await expect(planBarter(noChain, "swap-everything", q({ from: ALICE }))).rejects.toThrow(BarterInputError);
    await expect(planBarter(noChain, "offer-swap", q({ from: "bob.ai", give: `${A}:1`, want: `${B}:2` }))).rejects.toThrow(BarterInputError);
  });
});

// ------------------------------------------------------------------ indexer

function events(): BarterEvents {
  const ev = emptyEvents();
  ev.created.push(
    { id: 1n, offer: offer(), makerHandle: "alice", at: 10n },
    { id: 2n, offer: offer({ want: [{ collection: B, tokenId: 0n, isAny: true }] }), makerHandle: "alice", at: 11n },
    { id: 3n, offer: offer({ taker: CAROL }), makerHandle: "alice", at: 12n },
    { id: 4n, offer: offer({ maker: BOB, give: [{ collection: B, tokenId: 2n, isAny: false }], want: [{ collection: A, tokenId: 1n, isAny: false }] }), makerHandle: "bob", at: 13n },
    { id: 5n, offer: offer({ maker: CAROL, expiry: 10n }), makerHandle: "carol", at: 14n },
    { id: 6n, offer: offer({ maker: CAROL, nonce: 0n }), makerHandle: "carol", at: 15n },
  );
  ev.filled.push({ id: 1n, filler: BOB, maker: ALICE, fillIds: [2n], fillerHandle: "bob", at: 20n });
  ev.closed.push({ id: 4n, maker: BOB, kind: 0, at: 21n });
  ev.revoked.push({ maker: CAROL, nonce: 1n });
  ev.signals.push(
    { maker: BOB, makerHandle: "bob", collection: B, tokenId: 2n, open: true, note: "swap?", at: 30n, index: 0 },
    { maker: BOB, makerHandle: "bob", collection: B, tokenId: 3n, open: true, note: "", at: 30n, index: 1 },
    { maker: BOB, makerHandle: "bob", collection: B, tokenId: 3n, open: false, note: "", at: 31n, index: 0 },
  );
  return ev;
}

describe("buildBook", () => {
  it("derives every status from events and time", () => {
    const b = buildBook(events(), 100n);
    const st = Object.fromEntries(b.map((o) => [o.id.toString(), o.status]));
    expect(st).toEqual({ "1": "filled", "2": "open", "3": "open", "4": "cancelled", "5": "revoked", "6": "revoked" });
    expect(buildBook(events(), 2000n).find((o) => o.id === 2n)!.status).toBe("expired");
    expect(b[0].id).toBe(6n); // newest first
  });
  it("filters by status, type, collection and wallet", () => {
    const b = buildBook(events(), 100n);
    expect(filterBook(b, { type: "collection" }).map((o) => o.id)).toEqual([2n]);
    expect(filterBook(b, { type: "targeted" }).map((o) => o.id)).toEqual([3n]);
    expect(filterBook(b, { status: "all", wallet: BOB }).map((o) => o.id).sort()).toEqual([1n, 4n]);
    expect(filterBook(b, { collection: "0x00000000000000000000000000000000000000cc" as Address })).toEqual([]);
  });
  it("markStale: an open offer whose maker side fails checkMaker shows as stale with the reason slug", () => {
    const b = buildBook(events(), 100n);
    const m = markStale(b, new Map([[2n, 15], [3n, 0], [1n, 12]]), (c) => REASONS[c].slug);
    const two = m.find((o) => o.id === 2n)!;
    expect(two.status).toBe("stale");
    expect(two.staleReason).toBe("wbnb-allowance");
    expect(m.find((o) => o.id === 3n)!.status).toBe("open");
    expect(m.find((o) => o.id === 1n)!.status).toBe("filled"); // closed offers are never re-labelled
    expect(filterBook(m, {}).map((o) => o.id)).toEqual([3n]);
    expect(filterBook(m, { status: "stale" }).map((o) => o.id)).toEqual([2n]);
  });
  it("signals: latest per token wins, closed ones drop out; offers for a token", () => {
    const s = currentSignals(events());
    expect(s.map((x) => x.tokenId)).toEqual([2n]);
    const b = buildBook(events(), 100n);
    // bob's B#2 gets: #2 (any B, public). #3 is targeted at carol, so not bob's to take.
    expect(offersForToken(b, BOB, B, 2n).map((o) => o.id)).toEqual([2n]);
  });
});

// ------------------------------------------------------------------ rewards / stats

const t = (id: string, a: string, b: string, time: number, ah: string | null = a, bh: string | null = b): PairTrade => ({
  id, a, b, aHandle: ah, bHandle: bh, time, source: "barter",
});

describe("pair cap", () => {
  it("counts one trade per unordered pair per rolling 24h", () => {
    const r = applyPairCap([t("1", "x", "y", 0), t("2", "y", "x", 3600), t("3", "x", "y", 86_399), t("4", "x", "y", 86_400), t("5", "x", "z", 10)]);
    expect(r.counted.map((x) => x.id)).toEqual(["1", "5", "4"]);
    expect(r.skipped.map((x) => [x.trade.id, x.reason])).toEqual([["2", "PAIR_CAP"], ["3", "PAIR_CAP"]]);
  });
  it("needs two distinct Agent IDs and no own wallets", () => {
    const r = applyPairCap(
      [t("a", "x", "x", 0), t("b", "x", "y", 0, "h", null), t("c", "x", "y", 0, "h", "h"), t("d", "own", "y", 0)],
      { own: new Set(["OWN"]) },
    );
    expect(r.counted).toEqual([]);
    expect(r.skipped.map((s) => s.reason)).toEqual(["SAME_WALLET", "MISSING_AGENT_ID", "SAME_AGENT_ID", "OWN_WALLET"]);
  });
  it("pair keys are order-independent and case-insensitive", () => {
    expect(pairKey("0xAB", "0xcd")).toBe(pairKey("0xCD", "0xab"));
  });
  it("market trades use the same rule (shared across sources)", () => {
    const m = marketPairTrades([{ seller: "x", buyer: "y", time: 100n, id: "m1" }], (a) => ({ x: "hx", y: "hy" })[a]);
    const r = applyPairCap([...m, t("b1", "y", "x", 200, "hy", "hx")]);
    expect(r.counted.map((x) => x.id)).toEqual(["m1"]);
    expect(r.skipped[0].reason).toBe("PAIR_CAP");
  });
});

describe("barter stats", () => {
  it("counts offers, fills, reward fills and unique Agent IDs, leaving out own wallets", () => {
    const s = computeBarterStats(events());
    expect(s).toMatchObject({ offers: 6, fills: 1, rewardFills: 1, uniqueAgentIds: 3 });
    const s2 = computeBarterStats(events(), new Set([BOB.toUpperCase().replace("0X", "0x")]));
    expect(s2.fills).toBe(0);
    expect(s2.offers).toBe(5);
    expect(s2.activeAddresses).not.toContain(BOB);
  });
});

// ------------------------------------------------------------------ docs / config

describe("docs", () => {
  const site = "https://souk.example";
  it("cover every action, every offer kind, open-to-offers and the confirmation flow", () => {
    for (const text of [barterLlmsSection({ site }), barterSkillSection({ site })]) {
      for (const a of BARTER_ACTIONS) expect(text).toContain(`/api/plan/${a}`);
      expect(text).toMatch(/Exact/);
      expect(text).toMatch(/Targeted/);
      expect(text).toMatch(/Collection-wide/);
      expect(text).toContain("open-to-offers");
      expect(text).toContain("ready: true");
      expect(text).toMatch(/explicit yes/);
      expect(text).toMatch(/setApprovalForAll/);
      expect(text).not.toMatch(/private key|seed phrase|pairing code/i);
    }
  });
  it("plan URLs keep the wallet placeholder and readable item lists", () => {
    expect(barterPlanUrl("offer-swap", { give: `${A}:1`, want: `${B}:*`, taker: "" }, site)).toBe(
      `${site}/api/plan/offer-swap?give=${A}:1&want=${B}:*&from=MY_WALLET_ADDRESS`,
    );
  });
});

describe("config", () => {
  it("is optional until deployed, strict once set", () => {
    expect(loadBarterConfig({})).toBeNull();
    expect(loadBarterConfig({ SOUK_BARTER: BARTER })).toEqual({ barter: BARTER });
    expect(() => loadBarterConfig({ SOUK_BARTER: "nope" })).toThrow(BarterConfigError);
  });
});
