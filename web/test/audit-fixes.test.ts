// Fixes from the external hackathon audit (2026-12-02).
import { afterEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { fillPrompt } from "@/components/AgentPrompt";
import { IS_WALLET, MAX_IMAGE_BYTES, MAX_NAMES, ON_CHAIN_SVG_CAP, checkDropConfig, type DropForm } from "@/lib/dropConfig";

describe("prompt fields", () => {
  it("puts what the user typed into the sentence and the link", () => {
    const prompt = "List my NFT #TOKEN_ID from COLLECTION for PRICE BNB https://s/api/plan/list?collection=COLLECTION&tokenId=TOKEN_ID&price=PRICE";
    const fields = [{ token: "COLLECTION" }, { token: "TOKEN_ID" }, { token: "PRICE" }];
    const out = fillPrompt(prompt, fields, { COLLECTION: "0xabc", TOKEN_ID: "714", PRICE: "0.02" });
    expect(out).toBe("List my NFT #714 from 0xabc for 0.02 BNB https://s/api/plan/list?collection=0xabc&tokenId=714&price=0.02");
  });

  it("leaves a placeholder in place until it is filled, and never touches longer words", () => {
    expect(fillPrompt("PRICE PRICES", [{ token: "PRICE" }], {})).toBe("PRICE PRICES");
    expect(fillPrompt("PRICE PRICES", [{ token: "PRICE" }], { PRICE: "1" })).toBe("1 PRICES");
  });
});

describe("drop limits match the contract", () => {
  const base: DropForm = {
    name: "Cats",
    symbol: "CAT",
    description: "",
    image: "ipfs://bafyart",
    imageExt: "",
    perTokenImage: false,
    maxSupply: 100,
    perPerson: 1,
    price: "0",
    allowlist: [],
  };
  const fields = (patch: Partial<DropForm>) => checkDropConfig({ ...base, ...patch }, 0).map((e) => e.field);

  it("uses SoukDrop's MAX_IMAGE (6144) and name cap (200)", () => {
    expect(MAX_IMAGE_BYTES).toBe(6144);
    expect(MAX_NAMES).toBe(200);
    expect(fields({ image: `data:image/svg+xml;base64,${"A".repeat(6144 - 26)}` })).toEqual([]);
    expect(fields({ image: `data:image/svg+xml;base64,${"A".repeat(6144 - 25)}` })).toContain("image");
    expect(fields({ allowlist: Array.from({ length: 201 }, (_, i) => `n${i}`) })).toContain("allowlist");
  });

  it("only offers on-chain art for an SVG whose data URI fits", () => {
    const uriLen = 26 + Math.ceil(ON_CHAIN_SVG_CAP / 3) * 4;
    expect(uriLen).toBeLessThanOrEqual(MAX_IMAGE_BYTES);
    expect(26 + Math.ceil((ON_CHAIN_SVG_CAP + 3) / 3) * 4).toBeGreaterThan(MAX_IMAGE_BYTES);
  });

  it("allows printable ASCII only, like the contract", () => {
    expect(fields({ name: "Café" })).toContain("name");
    expect(fields({ description: "tab\there" })).toContain("description");
    expect(fields({ description: "~ fine: #1 & (two) {three} |four|" })).toEqual([]);
  });
});

describe("chain outages", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it("the plan API answers JSON 503, not an empty 500, when the chain can't be read", async () => {
    vi.resetModules();
    vi.stubEnv("SOUK_RPC_URL", "http://127.0.0.1:9");
    vi.stubEnv("SOUK_MARKET", "0x1111111111111111111111111111111111111111");
    vi.stubEnv("SOUK_LAUNCHPAD", "0x2222222222222222222222222222222222222222");
    const { GET } = await import("@/app/api/plan/[action]/route");
    const res = await GET(
      new NextRequest("http://x/api/plan/buy?from=0x3333333333333333333333333333333333333333&collection=0x4444444444444444444444444444444444444444&tokenId=1"),
      { params: Promise.resolve({ action: "buy" }) },
    );
    expect(res.status).toBe(503);
    expect(await res.json()).toMatchObject({ ok: false, action: "buy", code: "CHAIN_UNAVAILABLE" });
  }, 60_000);
});

describe("lists take names or wallets", () => {
  it("accepts .ai names and 0x wallets, refuses anything else", () => {
    const base: DropForm = { name: "Cats", symbol: "CAT", description: "", image: "ipfs://bafyart", imageExt: "", perTokenImage: false, maxSupply: 100, perPerson: 1, price: "0", allowlist: [] };
    const f = (allowlist: string[]) => checkDropConfig({ ...base, allowlist }, 0).map((e) => e.field);
    expect(f(["alice", "0x17151e925274e878912d339760132e966dee67c3"])).toEqual([]);
    expect(f(["Alice!"])).toContain("allowlist");
    expect(IS_WALLET.test("0x17151e925274e878912d339760132e966dee67c3")).toBe(true);
    expect(IS_WALLET.test("0x1234")).toBe(false); // a valid .ai name, not a wallet
  });
});
