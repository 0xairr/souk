// End-to-end on a local anvil chain (no fork, no keys): deploys a mock Agent ID registry, two ERC-721s and the real
// SoukBarter bytecode from ../contracts/out, then runs every barter plan action and SENDS the exact transactions the
// plans return (anvil --auto-impersonate stands in for the Agentic Wallet). If a plan's transactions don't do what its
// summary says, these fail. Needs Foundry's anvil on PATH (or ANVIL=/path/to/anvil) and `forge build` output.
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { createServer } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  createPublicClient,
  createTestClient,
  createWalletClient,
  encodeFunctionData,
  erc721Abi,
  http,
  parseEther,
  zeroAddress,
  type Abi,
  type Address,
  type Hex,
  type PublicClient,
} from "viem";
import { foundry } from "viem/chains";
import { soukBarterAbi } from "@/lib/barter/abi";
import { hashOffer, normaliseOffer } from "@/lib/barter/core";
import { barterState, readState, buildBook, currentSignals, markStale, offersForToken, resetBarterCache } from "@/lib/barter/indexer";
import { REASONS } from "@/lib/barter/core";
import { wbnbAbi } from "@/lib/wbnb";
import { planBarter, type BarterCtx, type BarterPlanResult } from "@/lib/barter/plan";
import { computeBarterStats } from "@/lib/barter/rewards";

const OUT = process.env.BARTER_OUT ? new URL(`file://${process.env.BARTER_OUT.replace(/\/?$/, "/")}`) : new URL("../../contracts/out/", import.meta.url);
const art = (file: string, name: string) => {
  const j = JSON.parse(readFileSync(new URL(`${file}/${name}.json`, OUT), "utf8"));
  return { abi: j.abi as Abi, bytecode: j.bytecode.object as Hex };
};

/** Skipped (not failed) when anvil or the forge build output is missing, so plain unit runs still work. */
const CAN_RUN =
  existsSync(new URL("SoukBarter.sol/SoukBarter.json", OUT)) &&
  spawnSync(process.env.ANVIL ?? "anvil", ["--version"], { stdio: "ignore" }).status === 0;

const ALICE = "0x00000000000000000000000000000000000a11ce" as Address;
const BOB = "0x0000000000000000000000000000000000000b0b" as Address;
const CAROL = "0x00000000000000000000000000000000000ca201" as Address;
const DAVE = "0x00000000000000000000000000000000000da7e0" as Address; // no Agent ID

let anvil: ChildProcess;
let rpc: string;
let client: PublicClient;
let barter: Address;
let reg: Address;
let wbnb: Address;
let A: Address;
let B: Address;
let ctx: BarterCtx;

async function freePort(): Promise<number> {
  return new Promise((res) => {
    const s = createServer();
    s.listen(0, () => {
      const p = (s.address() as { port: number }).port;
      s.close(() => res(p));
    });
  });
}

const wallet = (who: Address) => createWalletClient({ account: who, chain: foundry, transport: http(rpc) });

async function send(who: Address, to: Address | null, data: Hex, value = 0n, gas?: bigint) {
  const hash = to
    ? await wallet(who).sendTransaction({ to, data, value, ...(gas ? { gas } : {}) })
    : await wallet(who).sendTransaction({ data, value });
  const r = await client.waitForTransactionReceipt({ hash });
  expect(r.status).toBe("success");
  return r;
}

async function deploy(file: string, name: string, args: unknown[] = []) {
  const { abi, bytecode } = art(file, name);
  const hash = await wallet(ALICE).deployContract({ abi, bytecode, args });
  const r = await client.waitForTransactionReceipt({ hash });
  return { address: r.contractAddress!.toLowerCase() as Address, block: r.blockNumber };
}

async function write(who: Address, address: Address, abi: Abi, functionName: string, args: unknown[]) {
  const hash = await wallet(who).writeContract({ address, abi, functionName, args, chain: foundry } as never);
  return client.waitForTransactionReceipt({ hash });
}

/** Sends every step of a plan as `who`, exactly as returned, and checks each fits the gas the plan gave it. */
async function run(who: Address, r: BarterPlanResult) {
  if (!r.ok) throw new Error(`plan failed: ${r.code} ${r.error}`);
  for (const s of r.steps) {
    const rec = await send(who, s.to, s.data, BigInt(s.value), BigInt(s.gas));
    expect(rec.gasUsed <= BigInt(s.gas)).toBe(true);
  }
  resetBarterCache();
}

const q = (o: Record<string, string>) => new URLSearchParams(o);
const ownerOf = (c: Address, id: bigint) =>
  client.readContract({ address: c, abi: erc721Abi, functionName: "ownerOf", args: [id] }).then((a) => a.toLowerCase());

beforeAll(async () => {
  if (!CAN_RUN) return;
  const port = await freePort();
  rpc = `http://127.0.0.1:${port}`;
  anvil = spawn(process.env.ANVIL ?? "anvil", ["--port", String(port), "--auto-impersonate", "--silent"], { stdio: "ignore" });
  client = createPublicClient({ chain: foundry, transport: http(rpc) }) as PublicClient;
  for (let i = 0; i < 100; i++) {
    try {
      await client.getChainId();
      break;
    } catch {
      await new Promise((r) => setTimeout(r, 100));
    }
  }
  const test = createTestClient({ mode: "anvil", chain: foundry, transport: http(rpc) });
  for (const w of [ALICE, BOB, CAROL, DAVE]) await test.setBalance({ address: w, value: parseEther("100") });

  reg = (await deploy("MockAgentIdRegistry.sol", "MockAgentIdRegistry")).address;
  const regAbi = art("MockAgentIdRegistry.sol", "MockAgentIdRegistry").abi;
  for (const [w, h] of [[ALICE, "alice"], [BOB, "bob"], [CAROL, "carol"]] as const) await write(ALICE, reg, regAbi, "set", [w, h]);
  A = (await deploy("MockERC721.sol", "MockERC721")).address;
  B = (await deploy("MockERC721.sol", "MockERC721")).address;
  const nftAbi = art("MockERC721.sol", "MockERC721").abi;
  for (let i = 1n; i <= 6n; i++) {
    await write(ALICE, A, nftAbi, "mint", [ALICE, i]);
    await write(ALICE, B, nftAbi, "mint", [BOB, i]);
    await write(ALICE, B, nftAbi, "mint", [CAROL, 100n + i]);
  }
  await write(ALICE, A, nftAbi, "mint", [DAVE, 99n]);
  wbnb = (await deploy("MockWBNB.sol", "MockWBNB")).address;
  const d = await deploy("SoukBarter.sol", "SoukBarter", [reg, wbnb]);
  barter = d.address;
  ctx = {
    client,
    barter,
    registry: reg,
    wbnb,
    verified: [{ address: A, name: "Alpha" }],
    events: () => barterState(client, barter, reg, 0),
    offer: (id: bigint) => readState(client, barter, reg, id),
  };
}, 60_000);

afterAll(() => {
  anvil?.kill();
});

describe.skipIf(!CAN_RUN)("Souk Barter plans, sent for real on anvil", () => {
  it("hashOffer in TypeScript equals the contract's hashOffer", async () => {
    const o = normaliseOffer({
      maker: ALICE, taker: BOB, expiry: 123n, nonce: 4n, giveValue: 5n, wantValue: 6n,
      give: [{ collection: A, tokenId: 1n, isAny: false }],
      want: [{ collection: B, tokenId: 0n, isAny: true }, { collection: B, tokenId: 2n, isAny: false }],
    });
    expect(await client.readContract({ address: barter, abi: soukBarterAbi, functionName: "hashOffer", args: [o] })).toBe(hashOffer(o));
  });

  it("exact swap with WBNB from the maker: offer-swap (approve, wrap, approve WBNB, create) then accept-swap", async () => {
    const r = await planBarter(ctx, "offer-swap", q({ from: ALICE, give: `${A}:1`, want: `${B}:1`, days: "3", giveWbnb: "0.1" }));
    expect(r).toMatchObject({ ok: true });
    if (!r.ok) return;
    expect(r.steps.map((s) => s.label)).toEqual([
      expect.stringMatching(/^Approve Alpha #1/),
      expect.stringMatching(/^Wrap 0.1 BNB into WBNB/),
      expect.stringMatching(/^Let Souk Barter use up to 0.1 WBNB/),
      "Create the swap offer (nothing is deposited)",
    ]);
    expect(r.steps[1]).toMatchObject({ to: wbnb, value: parseEther("0.1").toString() });
    expect(r.steps.every((s, k) => k === 1 || s.value === "0")).toBe(true);
    expect(r.summary).toContain("You give: Alpha #1, 0.1 WBNB");
    expect(r.summary).toContain(`You get: the NFT collection at ${B} #1`);
    expect(r.warnings.join(" ")).toMatch(/not verified by Souk/);
    expect(r.warnings.join(" ")).toMatch(/one approval at a time/);
    await run(ALICE, r);
    expect(await client.getBalance({ address: barter })).toBe(0n);
    expect(await client.readContract({ address: wbnb, abi: wbnbAbi, functionName: "balanceOf", args: [barter] })).toBe(0n);

    const book = buildBook(await ctx.events(), (await client.getBlock()).timestamp);
    expect(book[0]).toMatchObject({ id: 1n, status: "open", makerHandle: "alice", types: ["exact"] });

    const a1 = await planBarter(ctx, "accept-swap", q({ from: BOB, offerId: "1" }));
    expect(a1).toMatchObject({ ok: true, ready: false });
    if (!a1.ok) return;
    expect(a1.steps).toHaveLength(2);
    expect(a1.steps[1].gasSource).toBe("budget");
    expect(a1.summary).toContain("You get: Alpha #1, 0.1 WBNB");
    await run(BOB, { ...a1, steps: [a1.steps[0]] }); // approvals only

    const a2 = await planBarter(ctx, "accept-swap", q({ from: BOB, offerId: "1" }));
    expect(a2).toMatchObject({ ok: true, ready: true });
    if (!a2.ok) return;
    expect(a2.steps).toHaveLength(1);
    expect(a2.steps[0]).toMatchObject({ gasSource: "estimated", value: "0" });
    await run(BOB, a2);
    expect(await ownerOf(A, 1n)).toBe(BOB);
    expect(await ownerOf(B, 1n)).toBe(ALICE);
    expect(await client.readContract({ address: wbnb, abi: wbnbAbi, functionName: "balanceOf", args: [BOB] })).toBe(parseEther("0.1"));
    expect(buildBook(await ctx.events(), 0n).find((o) => o.id === 1n)?.status).toBe("filled");

    const again = await planBarter(ctx, "accept-swap", q({ from: BOB, offerId: "1" }));
    expect(again).toMatchObject({ ok: false, code: "NotOpen" });
  });

  it("targeted collection-wide swap with WBNB from the filler (wrap + approve + NFT approve, then fill)", async () => {
    const r = await planBarter(ctx, "offer-swap", q({ from: ALICE, give: `${A}:2`, want: `${B}:*`, taker: "carol.ai", wantWbnb: "0.05" }));
    if (!r.ok) throw new Error(r.error);
    expect(r.summary).toContain("Only carol.ai can accept it");
    expect(r.summary).not.toContain(CAROL);
    expect(r.summary).toContain(`You get: any one NFT from the NFT collection at ${B}, 0.05 WBNB`);
    await run(ALICE, r);
    expect(buildBook(await ctx.events(), (await client.getBlock()).timestamp).find((o) => o.id === 2n)).toMatchObject({ offer: { taker: CAROL }, takerHandle: "carol" });
    const id = "2";
    await expect(planBarter(ctx, "accept-swap", q({ from: CAROL, offerId: id }))).rejects.toThrow(/pass fill/);
    expect(await planBarter(ctx, "accept-swap", q({ from: BOB, offerId: id, fill: "3" }))).toMatchObject({ ok: false, code: "TakerNotAllowed" });
    expect(await planBarter(ctx, "accept-swap", q({ from: CAROL, offerId: id, fill: "3" }))).toMatchObject({ ok: false, code: "TakerMissingToken" });
    const a1 = await planBarter(ctx, "accept-swap", q({ from: CAROL, offerId: id, fill: "104" }));
    if (!a1.ok) throw new Error(a1.error);
    expect(a1.ready).toBe(false);
    expect(a1.steps.map((s) => s.label.split(" ")[0])).toEqual(["Approve", "Wrap", "Let", "Fill"]);
    expect(a1.summary).toContain("0.05 WBNB is pulled from your wallet to the maker");
    await run(CAROL, { ...a1, steps: a1.steps.slice(0, -1) });
    const a2 = await planBarter(ctx, "accept-swap", q({ from: CAROL, offerId: id, fill: "104" }));
    if (!a2.ok || !a2.ready) throw new Error("not ready");
    expect(a2.steps[0].value).toBe("0");
    await run(CAROL, a2);
    expect(await ownerOf(B, 104n)).toBe(ALICE);
    expect(await ownerOf(A, 2n)).toBe(CAROL);
    expect(await client.readContract({ address: wbnb, abi: wbnbAbi, functionName: "balanceOf", args: [ALICE] })).toBe(parseEther("0.05"));
  });

  it("an offer goes stale when the maker un-approves WBNB or moves the NFT; accept-swap refuses with the reason", async () => {
    const r = await planBarter(ctx, "offer-swap", q({ from: ALICE, give: `${A}:3`, want: `${B}:2`, giveWbnb: "0.2" }));
    await run(ALICE, r);
    const checkMaker = async (id: bigint) => {
      const io = buildBook(await ctx.events(), (await client.getBlock()).timestamp).find((o) => o.id === id)!;
      return Number(await client.readContract({ address: barter, abi: soukBarterAbi, functionName: "checkMaker", args: [id, io.offer] }));
    };
    expect(await checkMaker(3n)).toBe(0);
    await send(ALICE, wbnb, encodeFunctionData({ abi: wbnbAbi, functionName: "approve", args: [barter, 0n] }));
    expect(REASONS[await checkMaker(3n)].slug).toBe("wbnb-allowance");
    const book = markStale(buildBook(await ctx.events(), (await client.getBlock()).timestamp), new Map([[3n, await checkMaker(3n)]]), (c) => REASONS[c].slug);
    expect(book.find((o) => o.id === 3n)).toMatchObject({ status: "stale", staleReason: "wbnb-allowance" });
    expect(await planBarter(ctx, "accept-swap", q({ from: BOB, offerId: "3" }))).toMatchObject({ ok: false, code: "MakerWbnbAllowance" });
    await send(ALICE, A, encodeFunctionData({ abi: erc721Abi, functionName: "transferFrom", args: [ALICE, CAROL, 3n] }));
    expect(REASONS[await checkMaker(3n)].slug).toBe("maker-no-longer-owns");
    expect(await planBarter(ctx, "accept-swap", q({ from: BOB, offerId: "3" }))).toMatchObject({ ok: false, code: "MakerMissingToken" });
    // cancel still works and moves nothing
    const c = await planBarter(ctx, "cancel-swap", q({ from: ALICE, offerId: "3" }));
    if (!c.ok) throw new Error(c.error);
    expect(c.summary).toContain("nothing needs refunding");
    expect(await planBarter(ctx, "cancel-swap", q({ from: BOB, offerId: "3" }))).toMatchObject({ ok: false, code: "NotMaker" });
    await run(ALICE, c);
  });

  it("Souk's own collections are named by Souk and don't get the not-verified warning", async () => {
    const own: BarterCtx = { ...ctx, soukLabel: async (c) => (c === B ? "Souk Chests" : null) };
    const r = await planBarter(own, "offer-swap", q({ from: ALICE, give: `${A}:6`, want: `${B}:6`, days: "3" }));
    expect(r, JSON.stringify(r)).toMatchObject({ ok: true });
    if (!r.ok) return;
    expect(r.summary).toContain("You get: Souk Chests #6");
    expect(r.warnings.join(" ")).not.toMatch(/not verified by Souk/);
    expect(r.untrustedNames ?? {}).not.toHaveProperty(B);
  });

  it("revoke-all-swaps then reclaim-swap (anyone) just closes the record", async () => {
    await run(ALICE, await planBarter(ctx, "offer-swap", q({ from: ALICE, give: `${A}:4`, want: `${B}:*` })));
    const rv = await planBarter(ctx, "revoke-all-swaps", q({ from: ALICE }));
    if (!rv.ok) throw new Error(rv.error);
    expect(rv.summary).toMatch(/1 open: #4/);
    await run(ALICE, rv);
    expect(buildBook(await ctx.events(), 0n).find((o) => o.id === 4n)?.status).toBe("revoked");
    const rc = await planBarter(ctx, "reclaim-swap", q({ from: CAROL, offerId: "4" }));
    if (!rc.ok) throw new Error(rc.error);
    expect(rc.summary).toContain("No value moves");
    await run(CAROL, rc);
    expect(await client.getBalance({ address: barter })).toBe(0n);
  });

  it("open-to-offers, then a targeted offer that shows up as received", async () => {
    const s = await planBarter(ctx, "open-to-offers", q({ from: BOB, collection: B, tokenId: "5", note: "swap for any Alpha\nplease" }));
    if (!s.ok) throw new Error(s.error);
    expect(s.summary).toContain('with your note "swap for any Alpha please"');
    await run(BOB, s);
    const sig = currentSignals(await ctx.events());
    expect(sig).toHaveLength(1);
    expect(sig[0]).toMatchObject({ maker: BOB, makerHandle: "bob", tokenId: 5n, note: "swap for any Alpha please" });
    await run(ALICE, await planBarter(ctx, "offer-swap", q({ from: ALICE, give: `${A}:5`, want: `${B}:5`, taker: BOB })));
    const book = buildBook(await ctx.events(), (await client.getBlock()).timestamp);
    expect(offersForToken(book, BOB, B, 5n).map((o) => o.id)).toEqual([5n]);
    expect(await planBarter(ctx, "open-to-offers", q({ from: ALICE, collection: B, tokenId: "5" }))).toMatchObject({ ok: false, code: "NOT_OWNER" });
  });

  it("refuses plans that would fail, in plain words", async () => {
    expect(await planBarter(ctx, "offer-swap", q({ from: DAVE, give: `${A}:99`, want: `${B}:6` }))).toMatchObject({ ok: false, code: "NoAgentId" });
    expect(await planBarter(ctx, "offer-swap", q({ from: ALICE, give: `${B}:6`, want: `${A}:6` }))).toMatchObject({ ok: false, code: "NOT_OWNER" });
    expect(await planBarter(ctx, "offer-swap", q({ from: ALICE, give: `${A}:6`, want: `${B}:6`, giveWbnb: "100000" }))).toMatchObject({ ok: false, code: "INSUFFICIENT_FUNDS" });
    expect(await planBarter(ctx, "offer-swap", q({ from: ALICE, give: `${A}:6`, want: `${B}:6,${B}:106` }))).toMatchObject({ ok: false, code: "BadWantedOwner" });
    expect(await planBarter(ctx, "offer-swap", q({ from: ALICE, give: `${A}:6`, want: `${reg}:*` }))).toMatchObject({ ok: false, code: "BadCollection" });
    expect(await planBarter(ctx, "offer-swap", q({ from: ALICE, give: `${A}:6`, want: `${B}:*`, taker: "nobody.ai" }))).toMatchObject({ ok: false, code: "UNKNOWN_NAME" });
    expect(await planBarter(ctx, "offer-swap", q({ from: ALICE, give: `${A}:6`, want: `${B}:*`, taker: "alice" }))).toMatchObject({ ok: false, code: "SelfTrade" });
    expect(await planBarter(ctx, "accept-swap", q({ from: BOB, offerId: "99" }))).toMatchObject({ ok: false, code: "NotOpen" });
    expect(await planBarter(ctx, "reclaim-swap", q({ from: BOB, offerId: "5" }))).toMatchObject({ ok: false, code: "NotReclaimable" });
  });

  it("stats and pair-cap scoring from the real events", async () => {
    const s = computeBarterStats(await ctx.events());
    expect(s.offers).toBe(5);
    expect(s.fills).toBe(2);
    expect(s.rewardFills).toBe(2); // alice-bob and alice-carol: two different pairs
    expect(s.uniqueAgentIds).toBe(3);
    expect(computeBarterStats(await ctx.events(), new Set([CAROL])).rewardFills).toBe(1);
  });
  it("re-approving a token for a new offer cancels the older offers it would revive (audit M1)", async () => {
    await run(ALICE, await planBarter(ctx, "offer-swap", q({ from: ALICE, give: `${A}:6`, want: `${B}:6` })));
    const old = buildBook(await ctx.events(), 0n).find((o) => o.status === "open" && o.offer.give.some((g) => g.collection === A && g.tokenId === 6n))!;
    // Alice gives up on it by clearing the approval instead of cancelling: the old offer can't fill for now.
    await send(ALICE, A, encodeFunctionData({ abi: erc721Abi, functionName: "approve", args: [zeroAddress, 6n] }));
    const r = await planBarter(ctx, "offer-swap", q({ from: ALICE, give: `${A}:6`, want: `${B}:106`, giveWbnb: "0.3" }));
    if (!r.ok) throw new Error(r.error);
    expect(r.steps[0].label).toContain(`Cancel your older offer #${old.id}`);
    expect(r.summary).toContain(`#${old.id}`);
    await run(ALICE, r);
    const book = buildBook(await ctx.events(), (await client.getBlock()).timestamp);
    expect(book.find((o) => o.id === old.id)?.status).toBe("cancelled");
    expect(await planBarter(ctx, "accept-swap", q({ from: BOB, offerId: String(old.id) }))).toMatchObject({ ok: false });
    // a token that is still approved leaves the maker's other offers alone
    const again = await planBarter(ctx, "offer-swap", q({ from: ALICE, give: `${A}:6`, want: `${B}:4` }));
    if (!again.ok) throw new Error(again.error);
    expect(again.steps.some((s) => s.label.startsWith("Cancel"))).toBe(false);
  });

  it("accepting a swap keeps the WBNB allowance that backs the taker's own open offers (audit L1)", async () => {
    const nftAbi = art("MockERC721.sol", "MockERC721").abi;
    await write(ALICE, A, nftAbi, "mint", [ALICE, 7n]);
    await run(BOB, await planBarter(ctx, "offer-swap", q({ from: BOB, give: `${B}:3`, want: `${A}:7`, wantWbnb: "0.05" })));
    const book = buildBook(await ctx.events(), (await client.getBlock()).timestamp);
    const bobs = book.find((o) => o.status === "open" && o.offer.give.some((g) => g.collection === B && g.tokenId === 3n))!;
    const alices = book.find((o) => o.offer.maker === ALICE && o.status === "open" && o.offer.giveValue === parseEther("0.3"))!;
    const a = await planBarter(ctx, "accept-swap", q({ from: ALICE, offerId: String(bobs.id) }));
    if (!a.ok) throw new Error(a.error);
    // her WBNB balance drops below what her own offer adds; the plan says so instead of wrapping more on its own
    expect(a.warnings[0]).toMatch(/less than the 0.3 WBNB your own open offers add/);
    await run(ALICE, a);
    expect(await ownerOf(A, 7n)).toBe(BOB);
    const allowance = await client.readContract({ address: wbnb, abi: wbnbAbi, functionName: "allowance", args: [ALICE, barter] });
    expect(allowance >= parseEther("0.3")).toBe(true); // the fill didn't eat the allowance her open offer relies on
  });
});
