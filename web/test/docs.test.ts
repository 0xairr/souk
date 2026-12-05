import { beforeAll, describe, expect, it } from "vitest";
import { PLAN_ACTIONS, RISK_WARNING } from "@/lib/plan";
import { llmsTxt, skillMd } from "@/lib/docs";
import { checkDropConfig, decodeConfig, encodeConfig, type DropForm } from "@/lib/dropConfig";

const MARKET = "0x5b73c5498c1e3b4dba84de0f1833c4a029d90519";

beforeAll(() => {
  process.env.SOUK_MARKET = MARKET;
  process.env.SOUK_LAUNCHPAD = "0x7fa9385be102ac3eac297483dd6233d62b3e1496";
});

describe("agent docs", () => {
  it("llms.txt lists every plan action, the safety flow and the market address", async () => {
    const { GET } = await import("@/app/llms.txt/route");
    const text = await (await GET()).text();
    for (const a of PLAN_ACTIONS) expect(text).toContain(`/api/plan/${a}`);
    expect(text).toContain("Developer Mode");
    expect(text).toContain(MARKET);
    expect(text).toContain(RISK_WARNING);
  });

  it("skill.md walks the agent through check, plan, yes, preview, execute and warns about transferFrom", async () => {
    const { GET } = await import("@/app/skill.md/route");
    const res = await GET();
    const text = await res.text();
    expect(res.headers.get("content-type")).toContain("text/markdown");
    for (const s of ["baw wallet settings --json", "Developer Mode", "/api/plan/", "say yes", "baw contract-call preview", "baw contract-call execute"]) {
      expect(text).toContain(s);
    }
    expect(text).toMatch(/never[^.]*transferFrom/i);
    expect(text).toContain("Launching a drop end to end");
    expect(text).toContain('"kind": "gtd"');
    for (const x of ["/api/listings", "/api/offers", "baw wallet address", "PRICE_CHANGED", "untrustedName"]) expect(text).toContain(x);
    expect(text).toContain('"perPerson": 1');
    expect(text).toContain(RISK_WARNING);
  });
});

describe("create-a-drop checks mirror the contract", () => {
  const base: DropForm = {
    name: "Cats",
    symbol: "CAT",
    description: "Nine lives.",
    image: "ipfs://bafyart",
    imageExt: "",
    perTokenImage: false,
    maxSupply: 100,
    perPerson: 1,
    price: "0",
    allowlist: [],
  };

  it("accepts a valid edition and round-trips through the plan URL encoding", () => {
    expect(checkDropConfig(base)).toEqual([]);
    expect(decodeConfig(encodeConfig(base))).toEqual(base);
  });

  it("names each field the contract would reject", () => {
    const bad = (patch: Partial<DropForm>) => checkDropConfig({ ...base, ...patch }).map((e) => e.field);
    expect(bad({ name: 'Say "hi"' })).toEqual(["name"]);
    expect(bad({ description: "two\nlines" })).toEqual(["description"]);
    expect(bad({ image: "https://x.io/a.png" })).toEqual(["image"]);
    expect(bad({ perTokenImage: true, image: "ipfs://bafyfolder", imageExt: ".png" })).toEqual(["image"]);
    expect(bad({ perTokenImage: true, image: "ipfs://bafyfolder/", imageExt: "png" })).toEqual(["imageExt"]);
    expect(bad({ imageExt: ".png" })).toEqual(["imageExt"]);
    expect(bad({ maxSupply: 0 })).toEqual(["maxSupply"]);
    expect(bad({ perPerson: 101 })).toEqual(["perPerson"]);
    expect(bad({ maxSupply: 3, perPerson: 4 })).toEqual(["perPerson"]);
    expect(bad({ price: "abc" })).toEqual(["price"]);
    expect(bad({ allowlist: ["Bob"] })).toEqual(["allowlist"]);
    expect(bad({ start: 2_000, end: 1_000 })).toEqual(["end"]);
  });

  it("checks GTD and FCFS phases the way the contract does", () => {
    const gtd = { kind: "gtd" as const, start: 1_000, price: "0", perPerson: 1, names: ["bob"] };
    const fcfs = { kind: "fcfs" as const, start: 2_000, price: "0.01", perPerson: 2, names: ["carol"] };
    expect(checkDropConfig({ ...base, start: 3_000, phases: [gtd, fcfs] }, 0)).toEqual([]);
    const fields = (patch: Partial<DropForm>) => checkDropConfig({ ...base, start: 3_000, ...patch }, 0).map((e) => e.field);
    expect(fields({ start: undefined, phases: [gtd] })).toContain("start");
    expect(checkDropConfig({ ...base, start: 3_000, phases: [{ ...fcfs, start: NaN }] }, 0).map((e) => e.message)).toContain("Set when FCFS starts.");
    expect(fields({ phases: [gtd, { ...fcfs, start: 1_300 }] })).toContain("phases"); // under 10 minutes after GTD
    expect(fields({ phases: [fcfs, { ...gtd, start: 2_500 }] })).toContain("phases"); // GTD only first
    expect(fields({ phases: [{ ...gtd, start: 3_000 }] })).toContain("phases"); // must start before the main mint
    expect(fields({ maxSupply: 1, perPerson: 1, phases: [{ ...gtd, names: ["bob", "carol"] }] })).toContain("phases"); // GTD must fit
  });
});

describe("the signed-listing flow reaches agents", () => {
  const ctx = { site: "https://soukagent.xyz", market: "0xMKT", launchpad: "0xLP" };

  for (const [name, render] of [
    ["skill.md", skillMd],
    ["llms.txt", llmsTxt],
  ] as const) {
    it(`${name} spells out approve, sign, then POST`, () => {
      const text = render(ctx);
      expect(text).toContain("Signed listings");
      expect(text).toContain("baw sign-message");
      // agents run the command verbatim and post baw's two fields as returned; both were real breaks
      expect(text).toContain("signCommand");
      // the stall a real user hit: agents sent the approval and stopped, so nothing was ever listed
      expect(text).toContain("Never stop after the transaction");
      expect(text).toContain("steps[]");
      expect(text).toContain("signatureRecovery");
      expect(text).toContain("baw sign-message result --order-id");
      expect(text).toContain("/api/orders");
      expect(text).toContain("approve(market, tokenId)");
      // the correction that cost me a wrong claim: signing again does not void the old price
      expect(text).toMatch(/Repricing is not free/i);
      // repricing goes through set-price, never a fresh list that leaves the old price live
      expect(text).toContain("Use `set-price`");
      expect(text).toContain("Never reprice by just listing again");
      expect(text).toContain("Souk Chests still use the escrow market");
      // the chest contract reads only the escrow market's sale log; agents must not promise otherwise
      expect(text).toContain("signed listings (every other collection) do not earn chests");
      // no un-interpolated template left behind
      expect(text).not.toContain("${");
    });
  }
});
