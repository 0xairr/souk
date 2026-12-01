import { describe, expect, it, vi } from "vitest";
import { resolveUri, tokenMeta } from "@/lib/media";
import type { ReaderCtx } from "@/lib/chain";

const GATEWAY = "souk.mypinata.cloud";

describe("resolveUri", () => {
  it("maps ipfs:// to the gateway and passes https and data images through", () => {
    expect(resolveUri("ipfs://bafy/1.png", GATEWAY)).toBe("https://souk.mypinata.cloud/ipfs/bafy/1.png");
    expect(resolveUri("ipfs://ipfs/bafy/1.png", GATEWAY)).toBe("https://souk.mypinata.cloud/ipfs/bafy/1.png");
    expect(resolveUri("https://x.io/a.png", GATEWAY)).toBe("https://x.io/a.png");
    expect(resolveUri("data:image/svg+xml;base64,PHN2Zz4=", GATEWAY)).toBe("data:image/svg+xml;base64,PHN2Zz4=");
  });

  it("refuses anything else", () => {
    for (const bad of ["javascript:alert(1)", "http://x.io/a.png", "data:text/html,<b>", "ftp://x", "", "  "]) {
      expect(resolveUri(bad, GATEWAY)).toBeNull();
    }
  });
});

describe("tokenMeta", () => {
  it("never fetches metadata of an unverified collection that is not a Souk drop", async () => {
    const fetchSpy = vi.fn();
    const readContract = vi.fn(async ({ functionName }: { functionName: string }) => {
      if (functionName === "isDrop") return false;
      return "https://attacker.example/meta.json";
    });
    const ctx = {
      client: { readContract },
      market: "0x0000000000000000000000000000000000000001",
      launchpad: "0x0000000000000000000000000000000000000002",
      registry: "0x0000000000000000000000000000000000000003",
      verified: [],
      hiddenDrops: new Set<string>(),
    } as unknown as ReaderCtx;
    const meta = await tokenMeta(ctx, "0x00000000000000000000000000000000000000aa", 1n, {
      gateway: GATEWAY,
      fetchImpl: fetchSpy,
    });
    expect(meta).toBeNull();
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(readContract.mock.calls.map((c) => c[0].functionName)).not.toContain("tokenURI");
  });

  it("decodes on-chain JSON of a Souk drop without fetching", async () => {
    const json = { name: "Cats #1", image: "ipfs://bafyart", attributes: [{ trait_type: "Minted by", value: "bob.ai" }] };
    const uri = "data:application/json;base64," + Buffer.from(JSON.stringify(json)).toString("base64");
    const fetchSpy = vi.fn();
    const ctx = {
      client: {
        readContract: vi.fn(async ({ functionName }: { functionName: string }) =>
          functionName === "isDrop" ? true : uri,
        ),
      },
      verified: [],
    } as unknown as ReaderCtx;
    const meta = await tokenMeta(ctx, "0x00000000000000000000000000000000000000bb", 1n, {
      gateway: GATEWAY,
      fetchImpl: fetchSpy,
    });
    expect(meta).toEqual({
      name: "Cats #1",
      image: "https://souk.mypinata.cloud/ipfs/bafyart",
      attributes: [{ trait_type: "Minted by", value: "bob.ai" }],
    });
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
