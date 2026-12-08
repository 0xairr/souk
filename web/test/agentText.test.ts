// What agents read: llms.txt, skill.md and the steps every plan carries. These pin the fixes from the
// 2026-12-06 tester reports: placeholders a generic fetcher deleted, a contract list missing the market
// that signed listings actually use, and no way to confirm a new price past the read caches.
import { describe, expect, it } from "vitest";
import { llmsTxt, skillMd } from "@/lib/docs";
import { ESCROW_NOTE, planSteps } from "@/lib/plan";

// The live mainnet set (contracts/README.md), each checked on-chain on 2026-12-06 with `cast codesize`.
const ctx = {
  site: "https://soukagent.xyz",
  market: "0xf6e40c38adc92b76c62806773e8526d0af5fa502",
  marketV2: "0xb410bd24dffebe674a4a375ccf2b74eeced7bbc9",
  barter: "0x00000000000000000000000000000000000000ba",
  chests: "0xd12144df3b39697e78d822d10dfba6e8a6459bee",
  launchpad: "0x26f74fcf8d58685d88f660b7c839b11a86c054ee",
  launchpadV1: "0x2192a85acf8352444410772e2279cff4d768716b",
  launchpadV2: "0xafec10e8cf054846974f03c73849d49ea257732c",
};

/**
 * Anything a fetcher that reads the text as HTML would take for a tag and delete. A tester's agent got
 * `/api/plan/?from=&...` from `<action>?from=<the user's wallet address>`: both placeholders gone.
 */
const TAG = /<[A-Za-z/!?][^>]*>/;

describe.each([
  ["llms.txt", llmsTxt],
  ["skill.md", skillMd],
] as const)("%s", (_, render) => {
  const text = render(ctx);

  it("has no placeholder an HTML-minded fetcher would strip", () => {
    expect(text.match(TAG)?.[0]).toBeUndefined();
    expect(text).toContain("/api/plan/{action}?from={wallet}");
  });

  it("lists every live contract by name and version, including the one signed listings use", () => {
    for (const a of Object.values(ctx).slice(1)) expect(text).toContain(a);
    for (const name of ["SoukMarket (escrow)", "SoukMarketV2", "SoukChests", "SoukLaunchpad v3", "SoukDrop v3"]) {
      expect(text).toContain(name);
    }
    // the v3 drop implementation, read from the launchpad's implementation() on 2026-12-06
    expect(text).toContain("0x79b727071F583a9AE657d9CFe0aC7ca460436EA6");
    // a plan sending somewhere else is a reason to stop, said where the addresses are
    expect(text).toMatch(/`tx\.to`[^.]*one of these/);
  });

  it("no longer tells every seller their NFT leaves the wallet", () => {
    expect(text).not.toContain(ESCROW_NOTE);
  });

  it("says how to confirm a new listing past the caches: the POST reply, then the nonce", () => {
    expect(text).toContain("/api/orders?collection={collection}&tokenId={tokenId}");
    expect(text).toMatch(/cached/i);
    expect(text).toMatch(/nonce/);
  });
});

describe("plan steps", () => {
  it("carry no strippable placeholders either", () => {
    const steps = planSteps({ tx: true, sign: true, reprice: true }, ctx.site);
    expect(steps.map((s) => s.slice(0, 3))).toEqual(["1. ", "2. ", "3. "]);
    expect(steps.join("\n").match(TAG)?.[0]).toBeUndefined();
    expect(steps.join("\n")).toContain("--requestId {requestId}");
  });
});
