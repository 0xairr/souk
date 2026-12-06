import { afterEach, describe, expect, it, vi } from "vitest";

const CID = "bafybeigdyrzt5sfp7udm7hu76uh7y26nf3efuylqabf3oclgtqy55fbzdi";
const call = async (path: string[]) => {
  const { GET } = await import("@/app/api/img/[...path]/route");
  return GET(new Request("http://x/api/img"), { params: Promise.resolve({ path }) });
};
const svg = () => new Response("<svg/>", { headers: { "content-type": "image/svg+xml" } });

afterEach(() => vi.unstubAllGlobals());

describe("image route gateways", () => {
  it("tries the public Pinata gateway when the configured one doesn't have the file", async () => {
    const seen: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (u: string) => (seen.push(String(u)), String(u).includes("gateway.pinata.cloud") ? svg() : new Response("no", { status: 404 }))));
    const res = await call([CID, "1.svg"]);
    expect(res.status).toBe(200);
    expect(seen).toEqual([expect.not.stringContaining("gateway.pinata.cloud"), `https://gateway.pinata.cloud/ipfs/${CID}/1.svg`]);
  });

  it("asks only once when the configured gateway has it, and says 404 when neither does", async () => {
    const ok = vi.fn(async () => svg());
    vi.stubGlobal("fetch", ok);
    expect((await call([CID])).status).toBe(200);
    expect(ok).toHaveBeenCalledTimes(1);

    vi.stubGlobal("fetch", vi.fn(async () => new Response("no", { status: 404 })));
    expect((await call([CID])).status).toBe(404);
  });
});
