import { describe, expect, it } from "vitest";
import { ConfigError, REGISTRY, VERIFIED, loadConfig } from "@/lib/config";

const MARKET = "0x5b73C5498c1E3b4dbA84de0F1833c4a029d90519";
const LAUNCHPAD = "0x7FA9385bE102ac3EAc297483Dd6233D62b3e1496";

describe("loadConfig", () => {
  it("parses a full env and lower-cases addresses", () => {
    const c = loadConfig({
      SOUK_MARKET: MARKET,
      SOUK_LAUNCHPAD: LAUNCHPAD,
      SOUK_GENESIS: "0xAAAAaaaaAAAAaaaaAAAAaaaaAAAAaaaaAAAAaaaa",
      SOUK_RPC_URL: "https://rpc.example",
    });
    expect(c.chainId).toBe(56);
    expect(c.rpcUrl).toBe("https://rpc.example");
    expect(c.market).toBe(MARKET.toLowerCase());
    expect(c.launchpad).toBe(LAUNCHPAD.toLowerCase());
    expect(c.genesis).toBe("0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa");
    expect(c.registry).toBe(REGISTRY);
    expect(c.verified).toHaveLength(8);
  });

  it("defaults the RPC to publicnode and genesis to undefined", () => {
    const c = loadConfig({ SOUK_MARKET: MARKET, SOUK_LAUNCHPAD: LAUNCHPAD });
    expect(c.rpcUrl).toBe("https://bsc-rpc.publicnode.com");
    expect(c.genesis).toBeUndefined();
  });

  it("throws a ConfigError naming the missing variable", () => {
    expect(() => loadConfig({ SOUK_LAUNCHPAD: LAUNCHPAD })).toThrow(ConfigError);
    expect(() => loadConfig({ SOUK_LAUNCHPAD: LAUNCHPAD })).toThrow("SOUK_MARKET missing");
    expect(() => loadConfig({ SOUK_MARKET: "nope", SOUK_LAUNCHPAD: LAUNCHPAD })).toThrow(
      "SOUK_MARKET is not an address",
    );
  });

  it("splits own wallets and hidden drops into lower-cased sets", () => {
    const c = loadConfig({
      SOUK_MARKET: MARKET,
      SOUK_LAUNCHPAD: LAUNCHPAD,
      SOUK_OWN_WALLETS: "0xAbC0000000000000000000000000000000000001, 0xabc0000000000000000000000000000000000002",
      SOUK_HIDDEN_DROPS: "0xDEF0000000000000000000000000000000000003",
    });
    expect([...c.ownWallets]).toEqual([
      "0xabc0000000000000000000000000000000000001",
      "0xabc0000000000000000000000000000000000002",
    ]);
    expect(c.hiddenDrops.has("0xdef0000000000000000000000000000000000003")).toBe(true);
  });

  it("lists the eight verified collections with lower-cased addresses", () => {
    expect(VERIFIED.map((v) => v.name)).toContain("Relay");
    for (const v of VERIFIED) expect(v.address).toBe(v.address.toLowerCase());
  });
});
