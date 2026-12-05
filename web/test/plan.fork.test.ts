// Every plan is executed for real on the anvil fork: if the API's transaction doesn't do what its summary says,
// these fail. Fork state is shared with other fork test files, so owners are looked up, never assumed.
import { beforeAll, describe, expect, it } from "vitest";
import { createTestClient, erc721Abi, http, type Address } from "viem";
import { bsc } from "viem/chains";
import { inject } from "vitest";
import { agentIdRegistryAbi, soukMarketAbi } from "@/lib/abi";
import { souk } from "@/lib/chain";
import { APP_APPROVAL_NOTE, plan, type PlanResult } from "@/lib/plan";
import { AGENT_AI, OTHER_AI, RELAY, forkClient, forkCtx, impersonate } from "./anvil";

const client = forkClient();
const ctx = forkCtx();
const q = (o: Record<string, string>) => new URLSearchParams(o);

async function send(from: Address, r: PlanResult) {
  if (!r.ok) throw new Error(`plan failed: ${r.code} ${r.error}`);
  const wallet = await impersonate(from);
  const hash = await wallet.sendTransaction({ to: r.tx!.to, data: r.tx!.inputData, value: BigInt(r.tx!.value) });
  const receipt = await client.waitForTransactionReceipt({ hash });
  expect(receipt.status).toBe("success");
}

const ownerOf714 = () =>
  client.readContract({ address: RELAY, abi: erc721Abi, functionName: "ownerOf", args: [714n] }).then((a) => a.toLowerCase() as Address);

/** The three real Agent ID holders used on the fork. */
async function actors() {
  const holder = await ownerOf714();
  const pool = [AGENT_AI, OTHER_AI, holder].filter((a, i, all) => all.indexOf(a) === i);
  return pool;
}

beforeAll(async () => {
  for (const a of await actors()) await impersonate(a);
});

describe("plans execute as described", () => {
  it("list -> buy", async () => {
    const owner = await ownerOf714();
    const buyer = (await actors()).find((a) => a !== owner)!;
    const listing = await plan(ctx, "list", q({ from: owner, collection: RELAY, tokenId: "714", price: "0.02" }));
    expect(listing).toMatchObject({ ok: true, tx: { to: RELAY, value: "0" } });
    if (listing.ok) {
      expect(listing.summary).toBe(
        "List Relay #714 on Souk for 0.02 BNB. It moves into the Souk market contract until sold or cancelled; you can cancel any time. No approval needed.",
      );
      expect(listing.command).toContain(`--from ${owner} --to ${RELAY} --value 0 --inputData 0x`);
      // a tester's agent met the App's approval card unannounced; the plan now says it may come
      expect(listing.warnings).toContain(APP_APPROVAL_NOTE);
    }
    await send(owner, listing);
    const buy = await plan(ctx, "buy", q({ from: buyer, collection: RELAY, tokenId: "714" }));
    expect(buy).toMatchObject({ ok: true, tx: { to: ctx.market, value: "20000000000000000" } });
    await send(buyer, buy);
    expect(await ownerOf714()).toBe(buyer);
  });

  it("offer -> accept through the hook (token in the wallet)", async () => {
    const owner = await ownerOf714();
    const maker = (await actors()).find((a) => a !== owner)!;
    await send(maker, await plan(ctx, "offer", q({ from: maker, collection: RELAY, tokenId: "714", amount: "0.01", days: "1" })));
    const offerId = (await client.readContract({ address: ctx.market, abi: soukMarketAbi, functionName: "offerCount" })) - 1n;
    const accept = await plan(ctx, "accept", q({ from: owner, offerId: offerId.toString(), tokenId: "714" }));
    expect(accept).toMatchObject({ ok: true, tx: { to: RELAY } });
    await send(owner, accept);
    expect(await ownerOf714()).toBe(maker);
  });

  it("collection-offer -> accept while listed (uses acceptOffer)", async () => {
    const owner = await ownerOf714();
    const maker = (await actors()).find((a) => a !== owner)!;
    await send(owner, await plan(ctx, "list", q({ from: owner, collection: RELAY, tokenId: "714", price: "5" })));
    await send(maker, await plan(ctx, "collection-offer", q({ from: maker, collection: RELAY, amount: "0.01", days: "2" })));
    const offerId = (await client.readContract({ address: ctx.market, abi: soukMarketAbi, functionName: "offerCount" })) - 1n;
    const accept = await plan(ctx, "accept", q({ from: owner, offerId: offerId.toString(), tokenId: "714" }));
    expect(accept).toMatchObject({ ok: true, tx: { to: ctx.market } });
    await send(owner, accept);
    expect(await ownerOf714()).toBe(maker);
  });

  it("create-drop -> mint", async () => {
    const config = Buffer.from(
      JSON.stringify({ name: "Plan Cats", symbol: "PCAT", description: "Via the plan API.", image: "ipfs://bafyplan", maxSupply: 5, perPerson: 1, price: "0.001", allowlist: ["agent"] }),
    ).toString("base64url");
    const create = await plan(ctx, "create-drop", q({ from: OTHER_AI, config }));
    expect(create).toMatchObject({ ok: true, tx: { to: ctx.launchpad, value: "0" } });
    await send(OTHER_AI, create);
    const drop = (await souk(ctx).getDrops()).find((d) => d.name === "Plan Cats")!;
    expect(drop).toMatchObject({ allowlistOnly: true, price: 1_000_000_000_000_000n });
    const mint = await plan(ctx, "mint", q({ from: AGENT_AI, drop: drop.address, qty: "1" }));
    expect(mint).toMatchObject({ ok: true, tx: { to: drop.address, value: "1000000000000000" } });
    await send(AGENT_AI, mint);
    expect(await souk(ctx).getDropMinters(drop.address)).toEqual(["agent"]);
  });
});

describe("plan rejects", () => {
  it("a buyer without an Agent ID", async () => {
    const owner = await ownerOf714();
    await send(owner, await plan(ctx, "list", q({ from: owner, collection: RELAY, tokenId: "714", price: "0.03" })));
    const r = await plan(ctx, "buy", q({ from: "0x000000000000000000000000000000000000dead", collection: RELAY, tokenId: "714" }));
    expect(r).toMatchObject({ ok: false, code: "NoAgentId" });
    await send(owner, await plan(ctx, "cancel", q({ from: owner, collection: RELAY, tokenId: "714" })));
  });

  it("a reserved listing bought by the wrong .ai name", async () => {
    const owner = await ownerOf714();
    const outsider = (await actors()).find((a) => a !== owner)!;
    const reservedFor = (await souk(ctx).handleOf(owner))!; // a real .ai name that isn't the outsider's
    await send(owner, await plan(ctx, "list", q({ from: owner, collection: RELAY, tokenId: "714", price: "0.03", reservedFor })));
    const r = await plan(ctx, "buy", q({ from: outsider, collection: RELAY, tokenId: "714" }));
    expect(r).toMatchObject({ ok: false, code: "NotReservedForYou", error: "This listing is reserved for another .ai name." });
    await send(owner, await plan(ctx, "cancel", q({ from: owner, collection: RELAY, tokenId: "714" })));
  });

  it("listing a token the wallet doesn't own", async () => {
    const owner = await ownerOf714();
    const other = (await actors()).find((a) => a !== owner)!;
    const r = await plan(ctx, "list", q({ from: other, collection: RELAY, tokenId: "714", price: "1" }));
    expect(r).toMatchObject({ ok: false, code: "NOT_OWNER" });
  });

  it("accepting an expired offer", async () => {
    const owner = await ownerOf714();
    const maker = (await actors()).find((a) => a !== owner)!;
    await send(maker, await plan(ctx, "offer", q({ from: maker, collection: RELAY, tokenId: "714", amount: "0.01", days: "1" })));
    const offerId = (await client.readContract({ address: ctx.market, abi: soukMarketAbi, functionName: "offerCount" })) - 1n;
    const test = createTestClient({ mode: "anvil", chain: bsc, transport: http(inject("FORK_RPC")) });
    await test.increaseTime({ seconds: 2 * 86_400 });
    await test.mine({ blocks: 1 });
    const r = await plan(ctx, "accept", q({ from: owner, offerId: offerId.toString(), tokenId: "714" }));
    expect(r).toMatchObject({ ok: false, code: "OfferExpired", error: "This offer has expired." });
  });
});

it("plan rejects a buy from a wallet without enough BNB, in plain words", async () => {
  const owner = await ownerOf714();
  const buyer = (await actors()).find((a) => a !== owner)!;
  await send(owner, await plan(ctx, "list", q({ from: owner, collection: RELAY, tokenId: "714", price: "0.04" })));
  const test = createTestClient({ mode: "anvil", chain: bsc, transport: http(inject("FORK_RPC")) });
  await test.setBalance({ address: buyer, value: 0n });
  const r = await plan(ctx, "buy", q({ from: buyer, collection: RELAY, tokenId: "714" }));
  expect(r).toMatchObject({ ok: false, code: "INSUFFICIENT_FUNDS", error: "This wallet doesn't have enough BNB to pay for this and its gas." });
  await impersonate(buyer); // refund the test wallet
  await send(owner, await plan(ctx, "cancel", q({ from: owner, collection: RELAY, tokenId: "714" })));
});

describe("review fixes (C2, I1, I3)", () => {
  async function relayNamedDrop() {
    const creator = await impersonate(AGENT_AI);
    const config = Buffer.from(
      JSON.stringify({ name: "Relay", symbol: "RLY", description: "Not the real one.", image: "ipfs://bafyfake", maxSupply: 5, perPerson: 1, price: "0" }),
    ).toString("base64url");
    await send(AGENT_AI, await plan(ctx, "create-drop", q({ from: AGENT_AI, config })));
    void creator;
    const drops = await souk(ctx).getDrops();
    return drops.filter((d) => d.name === "Relay").at(-1)!.address;
  }

  it("C2: a drop named like a verified collection is never presented as it", async () => {
    const fake = await relayNamedDrop();
    await send(OTHER_AI, await plan(ctx, "mint", q({ from: OTHER_AI, drop: fake, qty: "1" })));
    await send(OTHER_AI, await plan(ctx, "list", q({ from: OTHER_AI, collection: fake, tokenId: "1", price: "0.5" })));
    const r = await plan(ctx, "buy", q({ from: AGENT_AI, collection: fake, tokenId: "1" }));
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.summary).not.toMatch(/Buy Relay/);
      expect(r.summary).toContain(fake);
      expect(r.warnings.join(" ")).toMatch(/not the verified collection/i);
    }
  });

  it("I1: plans refuse anything on a hidden drop", async () => {
    const fake = await relayNamedDrop();
    const r = await plan({ ...ctx, hiddenDrops: new Set([fake]) }, "mint", q({ from: OTHER_AI, drop: fake, qty: "1" }));
    expect(r).toMatchObject({ ok: false, code: "HIDDEN" });
  });

  it("I3: buy refuses when the price changed since the user copied it", async () => {
    const owner = await ownerOf714();
    const buyer = (await actors()).find((a) => a !== owner)!;
    await send(owner, await plan(ctx, "list", q({ from: owner, collection: RELAY, tokenId: "714", price: "0.03" })));
    const stale = await plan(ctx, "buy", q({ from: buyer, collection: RELAY, tokenId: "714", price: "0.02" }));
    expect(stale).toMatchObject({ ok: false, code: "PRICE_CHANGED" });
    const fresh = await plan(ctx, "buy", q({ from: buyer, collection: RELAY, tokenId: "714", price: "0.03" }));
    expect(fresh.ok).toBe(true);
    await send(owner, await plan(ctx, "cancel", q({ from: owner, collection: RELAY, tokenId: "714" })));
  });
});

it("create-drop refuses allowlist names that aren't Agent IDs", async () => {
  const config = Buffer.from(
    JSON.stringify({ name: "Ghost list", symbol: "GL", image: "ipfs://bafyghost", maxSupply: 5, perPerson: 1, allowlist: ["agent", "nosuchname999zz"] }),
  ).toString("base64url");
  const r = await plan(ctx, "create-drop", q({ from: AGENT_AI, config }));
  expect(r).toMatchObject({ ok: false, code: "UNKNOWN_NAME" });
  if (!r.ok) expect(r.error).toContain("nosuchname999zz.ai");
});

it("phases: a GTD drop mints at the GTD price for listed names only", async () => {
  const now = Number((await client.getBlock()).timestamp);
  const config = Buffer.from(
    JSON.stringify({
      name: "Phase Cats", symbol: "PHC", image: "ipfs://bafyphase", maxSupply: 10, perPerson: 1, price: "0.05",
      start: now + 3600,
      phases: [{ kind: "gtd", start: now - 10, price: "0.001", perPerson: 1, names: ["agent"] }],
    }),
  ).toString("base64url");
  const create = await plan(ctx, "create-drop", q({ from: OTHER_AI, config }));
  expect(create).toMatchObject({ ok: true });
  if (create.ok) expect(create.summary).toContain("GTD phase for 1 name");
  await send(OTHER_AI, create);
  const drop = (await souk(ctx).getDrops()).filter((d) => d.name === "Phase Cats").at(-1)!.address;

  const mint = await plan(ctx, "mint", q({ from: AGENT_AI, drop, qty: "1" }));
  expect(mint).toMatchObject({ ok: true, tx: { value: "1000000000000000" } });
  if (mint.ok) expect(mint.summary).toContain("GTD phase");
  await send(AGENT_AI, mint);

  // the creator holds an Agent ID but isn't on the GTD list
  const refused = await plan(ctx, "mint", q({ from: OTHER_AI, drop, qty: "1" }));
  expect(refused).toMatchObject({ ok: false, code: "NotOnPhaseList" });
});

it("gift: sends Relay #714 to a .ai name, resolved on-chain, with no address in the plan", async () => {
  const owner = await ownerOf714();
  expect(owner).not.toBe(ctx.market.toLowerCase()); // must be in a wallet, not listed
  const handle = owner === AGENT_AI.toLowerCase() ? null : "agent";
  const toName = handle ?? (await client.readContract({ address: ctx.registry, abi: agentIdRegistryAbi, functionName: "handleOf", args: [OTHER_AI] }));
  const toAddr = handle ? AGENT_AI : OTHER_AI;

  const self = await plan(ctx, "gift", q({ from: toAddr, collection: RELAY, tokenId: "714", to: `${toName}.ai` }));
  expect(self).toMatchObject({ ok: false }); // not the owner (or the name is their own)
  expect(await plan(ctx, "gift", q({ from: owner, collection: RELAY, tokenId: "714", to: "nosuchname123" }))).toMatchObject({ ok: false, code: "UnknownName" });

  const g = await plan(ctx, "gift", q({ from: owner, collection: RELAY, tokenId: "714", to: `${toName}.ai` }));
  expect(g).toMatchObject({ ok: true, tx: { to: RELAY, value: "0" } });
  if (g.ok) {
    expect(g.summary).toContain(`to ${toName}.ai for free`);
    expect(JSON.stringify(g).toLowerCase()).not.toContain(toAddr.toLowerCase().slice(2)); // the recipient's address never appears
  }
  await send(owner, g);
  expect(await ownerOf714()).toBe(toAddr.toLowerCase());
});

it("lists: a drop's allowlist can name a wallet; that wallet (with an Agent ID) mints, others are refused", async () => {
  const config = Buffer.from(
    JSON.stringify({ name: "Wallet List", symbol: "WLT", image: "ipfs://bafywallet", maxSupply: 5, perPerson: 1, price: "0", allowlist: [OTHER_AI.toLowerCase()] }),
  ).toString("base64url");
  const create = await plan(ctx, "create-drop", q({ from: AGENT_AI, config }));
  expect(create).toMatchObject({ ok: true });
  await send(AGENT_AI, create);
  const drop = (await souk(ctx).getDrops()).filter((d) => d.name === "Wallet List").at(-1)!.address;
  const ok = await plan(ctx, "mint", q({ from: OTHER_AI, drop, qty: "1" }));
  expect(ok).toMatchObject({ ok: true });
  await send(OTHER_AI, ok);
  expect(await plan(ctx, "mint", q({ from: AGENT_AI, drop, qty: "1" }))).toMatchObject({ ok: false, code: "NotAllowlisted" });
});
