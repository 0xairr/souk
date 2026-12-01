// Builds the app, starts it against the anvil fork, and checks every page renders real data or a friendly empty state.
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import { execFileSync, spawn, type ChildProcess } from "node:child_process";
import path from "node:path";

const webRoot = path.resolve(import.meta.dirname, "..");
const nextBin = path.join(webRoot, "node_modules", "next", "dist", "bin", "next");
const RELAY = "0xdb514d1a00662fda0dc531a4cf69cd908b7e84a9";
let server: ChildProcess | undefined;
let base = "";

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
  const port = 3100 + Math.floor(Math.random() * 800);
  server = spawn(process.execPath, [nextBin, "start", "-p", String(port)], {
    cwd: webRoot,
    stdio: "ignore",
    env: {
      ...process.env,
      SOUK_RPC_URL: inject("FORK_RPC"),
      SOUK_MARKET: inject("FORK_MARKET"),
      SOUK_LAUNCHPAD: inject("FORK_LAUNCHPAD"),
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
    expect(html).toContain("Trade NFTs through your agent");
    expect(html).toContain("NFT prices can go to zero.");
    expect(html.includes("Nothing is listed yet") || html.includes("On the market")).toBe(true);
    expect(html).toContain("sits in the Souk contract, not your wallet");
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
});
