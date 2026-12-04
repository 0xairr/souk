import { afterEach, describe, expect, it, vi } from "vitest";

const row = (slug: string, price: string | null, owners = 10) => ({
  collectionName: slug,
  floorNativePrice: price === null ? undefined : { price },
  owners,
  image: "https://static.example/c.png",
});

async function fresh(list: unknown[] | Error) {
  vi.resetModules();
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => {
      if (list instanceof Error) throw list;
      return { json: async () => ({ code: 0, data: { list } }) } as Response;
    }),
  );
  return import("@/lib/okx");
}

afterEach(() => vi.unstubAllGlobals());

describe("OKX floor feed", () => {
  it("reads floor, owners, cover and the OKX link for a top collection", async () => {
    const okx = await fresh([row("manekineko-nft-1", "0.3", 533)]);
    const s = await okx.collectionOkx("0x5ADD3EF02F9D0810A8936806E48EAAD958EC0B77");
    expect(s).toEqual({ floorBnb: 0.3, owners: 533, image: "https://static.example/c.png", url: "https://web3.okx.com/nft/collection/bsc/manekineko-nft-1" });
  });

  it("shows no floor when OKX has none, and nothing for collections we don't list", async () => {
    const okx = await fresh([row("bitlife", null)]);
    expect((await okx.collectionOkx("0xabd1780208a62b9cbf9d3b7a1617918d42493933"))?.floorBnb).toBeNull();
    expect(await okx.collectionOkx("0x0000000000000000000000000000000000000001")).toBeNull();
  });

  it("returns nothing (never throws) when OKX is down", async () => {
    const okx = await fresh(new Error("offline"));
    expect(await okx.collectionOkx("0x5add3ef02f9d0810a8936806e48eaad958ec0b77")).toBeNull();
  });

  it("formats floors without trailing zeros", async () => {
    const okx = await fresh([]);
    expect(okx.fmtBnb(0.05927682276229994)).toBe("0.05928 BNB");
    expect(okx.fmtBnb(0.3)).toBe("0.3 BNB");
  });
});
