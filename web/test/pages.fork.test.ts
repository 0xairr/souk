// Builds the app, starts it against the anvil fork, and checks every page renders real data or a friendly empty state.
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import { execFileSync, spawn, type ChildProcess } from "node:child_process";
import path from "node:path";
import { encodeAbiParameters, erc721Abi, zeroHash } from "viem";
import { soukDropAbi, soukLaunchpadAbi } from "@/lib/abi";
import { souk } from "@/lib/chain";
import { AGENT_AI, OTHER_AI, forkClient, forkCtx, impersonate } from "./anvil";

const webRoot = path.resolve(import.meta.dirname, "..");
const nextBin = path.join(webRoot, "node_modules", "next", "dist", "bin", "next");
const RELAY = "0xdb514d1a00662fda0dc531a4cf69cd908b7e84a9";
let server: ChildProcess | undefined;
let base = "";
let visibleDrop = "" as `0x${string}`;
let hiddenDrop = "" as `0x${string}`;
let otherHandle = "";

async function waitFor(url: string, tries = 120) {
  for (let i = 0; i < tries; i++) {
    try {
      const r = await fetch(url);
      if (r.status < 500) return;
    } catch {
      // not up yet
    }
    await new Promise((res) => setTimeout(res, 500));
  }
  throw new Error(`server did not start at ${url}`);
}

beforeAll(async () => {
  if (!process.env.SOUK_SKIP_BUILD) execFileSync(process.execPath, [nextBin, "build"], { cwd: webRoot, stdio: "ignore" });
  const client = forkClient();
  const ctx = forkCtx();
  const creator = await impersonate(AGENT_AI);
  const cfg = (name: string) => ({
    name,
    symbol: "PG",
    description: "A page test drop.",
    image: "ipfs://bafypagetest",
    imageExt: "",
    perTokenImage: false,
    maxSupply: 5,
    perPerson: 1,
    price: 0n,
    start: 0n,
    end: 0n,
    allowlist: [],
    phases: [], reserve: 0, revealable: false,
  });
  for (const name of ["Visible Lanterns", "Hidden Lanterns"]) {
    await client.waitForTransactionReceipt({
      hash: await creator.writeContract({ address: ctx.launchpad, abi: soukLaunchpadAbi, functionName: "createDrop", args: [cfg(name)] }),
    });
  }
  const all = await souk(ctx).getDrops();
  visibleDrop = all.find((d) => d.name === "Visible Lanterns")!.address;
  hiddenDrop = all.find((d) => d.name === "Hidden Lanterns")!.address;
  const minter = await impersonate(OTHER_AI);
  await client.waitForTransactionReceipt({
    hash: await minter.writeContract({ address: visibleDrop, abi: soukDropAbi, functionName: "mint", args: [1n] }),
  });
  // a hidden drop with a live listing: it must not appear anywhere on the site
  await client.waitForTransactionReceipt({
    hash: await minter.writeContract({ address: hiddenDrop, abi: soukDropAbi, functionName: "mint", args: [1n] }),
  });
  const listData = encodeAbiParameters([{ type: "uint8" }, { type: "uint256" }, { type: "bytes32" }], [1, 10n ** 16n, zeroHash]);
  await client.waitForTransactionReceipt({
    hash: await minter.writeContract({ address: hiddenDrop, abi: erc721Abi, functionName: "safeTransferFrom", args: [OTHER_AI, ctx.market, 1n, listData] }),
  });
  otherHandle = (await souk(ctx).handleOf(OTHER_AI))!;

  const port = 3100 + Math.floor(Math.random() * 800);
  server = spawn(process.execPath, [nextBin, "start", "-p", String(port)], {
    cwd: webRoot,
    stdio: "ignore",
    env: {
      ...process.env,
      SOUK_RPC_URL: inject("FORK_RPC"),
      SOUK_MARKET: inject("FORK_MARKET"),
      SOUK_LAUNCHPAD: inject("FORK_LAUNCHPAD"),
      SOUK_HIDDEN_DROPS: hiddenDrop,
    },
  });
  base = `http://127.0.0.1:${port}`;
  await waitFor(base);
}, 300_000);

afterAll(() => {
  server?.kill();
});

async function page(p: string) {
  const r = await fetch(base + p);
  return { status: r.status, html: await r.text() };
}

describe("pages", () => {
  it("home shows the pitch, the steps, the risk note and listings or an empty state", async () => {
    const { status, html } = await page("/");
    expect(status).toBe(200);
    expect(html).toContain("Trade NFTs");
    expect(html).toContain("through your");
    expect(html).toContain("Creator"); // the notched Collector / Creator switch
    expect(html).toContain("NFT prices can go to zero.");
    expect(html).toContain("Collections");
    expect(html).toContain(`/c/${RELAY}`); // one stall per collection
    expect(html).toContain("sits in the Souk contract, not your wallet");
    expect(html).toContain("Souk so far");
  });

  it("the market lists checked listings with search and filters, and the judges page shows the contracts", async () => {
    const m = await page("/market");
    expect(m.status).toBe(200);
    expect(m.html.includes("Search NFTs or .ai sellers") || m.html.includes("Nothing listed yet")).toBe(true); // grid or empty state
    expect(m.html).toContain("/sell");
    const j = await page("/judges");
    expect(j.status).toBe(200);
    expect(j.html).toContain("Agent ID is the core");
    expect(j.html).toContain(inject("FORK_MARKET"));
    expect(j.html).not.toContain("Rating"); // no ratings exist; nothing may suggest otherwise
  });

  it("a verified collection page names the collection", async () => {
    const { status, html } = await page(`/c/${RELAY}`);
    expect(status).toBe(200);
    expect(html).toContain("Relay");
    expect(html).toContain("Verified");
  });

  it("an item page shows the token and an agent prompt", async () => {
    const { status, html } = await page(`/c/${RELAY}/714`);
    expect(status).toBe(200);
    expect(html).toContain("Relay #714");
    expect(html).toContain("/api/plan/");
  });

  it("a .ai shop shows only listings, and unknown names 404", async () => {
    const shop = await page("/shop/agent");
    expect(shop.status).toBe(200);
    expect(shop.html).toContain("agent.ai");
    expect((await page("/shop/zzqqnotanameqq")).status).toBe(404);
  });

  it("junk collection addresses 404", async () => {
    expect((await page("/c/not-an-address")).status).toBe(404);
  });

  it("drops list shows visible drops and never hidden ones; hidden drop pages 404", async () => {
    const list = await page("/drops");
    expect(list.status).toBe(200);
    expect(list.html).toContain("Visible Lanterns");
    expect(list.html).not.toContain("Hidden Lanterns");
    expect((await page(`/drops/${hiddenDrop}`)).status).toBe(404);
    expect((await page(`/c/${hiddenDrop}`)).status).toBe(404);
    expect((await page(`/c/${hiddenDrop}/1`)).status).toBe(404);
    const shop = await page(`/shop/${otherHandle}`);
    expect(shop.status).toBe(200);
    expect(shop.html).not.toContain(`/c/${hiddenDrop}/1`);
  });

  it("a drop page shows who minted it and a mint prompt", async () => {
    const d = await page(`/drops/${visibleDrop}`);
    expect(d.status).toBe(200);
    expect(d.html).toContain("Visible Lanterns");
    expect(d.html).toContain("Minted by");
    expect(d.html).toContain("/api/plan/mint");
  });

  it("create, transparency and agents pages render", async () => {
    expect((await page("/create")).html).toContain("Create a drop");
    const sell = await page("/sell");
    expect(sell.status).toBe(200);
    expect(sell.html).toContain("Any NFT on BNB Chain can be listed");
    const t = await page("/transparency");
    expect(t.status).toBe(200);
    expect(t.html).toContain("no owner");
    expect(t.html).toContain(inject("FORK_MARKET"));
    expect((await page("/agents")).html).toContain("/llms.txt");
  });
});
