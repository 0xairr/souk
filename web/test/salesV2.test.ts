import { describe, expect, it } from "vitest";
import { souk, type ReaderCtx } from "@/lib/chain";

const V2 = "0xb410bd24dffebe674a4a375ccf2b74eeced7bbc9" as const;

function ctx(marketV2?: `0x${string}`): ReaderCtx {
  const sale = {
    collection: "0x5ADD3EF02F9D0810A8936806E48EAAD958EC0B77",
    tokenId: 3n,
    seller: "0x9D3ADF2FBDA2E16F7FF22F47E69F05F0250A2010",
    buyer: "0xC96EACB13BC3CEF272FF6352CE1E6DCE37D3C607",
    price: 10n ** 15n,
    time: 1_765_000_000,
  };
  const client = {
    readContract: async ({ address, functionName }: { address: string; functionName: string }) => {
      if (address !== V2) throw new Error("only the V2 market should be read");
      if (functionName === "saleCount") return 1n;
      if (functionName === "sales") return [[sale], 1n];
      throw new Error(functionName);
    },
  };
  return {
    client: client as unknown as ReaderCtx["client"],
    market: "0xf6e40c38adc92b76c62806773e8526d0af5fa502",
    marketV2,
    launchpad: "0x26f74fcf8d58685d88f660b7c839b11a86c054ee",
    registry: "0x60b9262456de011f7d15a54cdd8c48baaa8b022f",
    verified: [],
    hiddenDrops: new Set(),
  };
}

describe("V2 sales are read for the stats, in the escrow market's shape", () => {
  it("reads them lowercased, never as offer fills", async () => {
    const [s] = await souk(ctx(V2)).getSalesV2();
    expect(s.collection).toBe("0x5add3ef02f9d0810a8936806e48eaad958ec0b77");
    expect(s.seller).toBe("0x9d3adf2fbda2e16f7ff22f47e69f05f0250a2010");
    expect(s.time).toBe(1_765_000_000n);
    expect(s.viaOffer).toBe(false);
  });

  it("reads nothing when V2 is switched off", async () => {
    expect(await souk(ctx(undefined)).getSalesV2()).toEqual([]);
  });
});
