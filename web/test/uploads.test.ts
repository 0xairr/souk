import { describe, expect, it, vi } from "vitest";
import { MAX_BYTES, checkUploadRequest, cleanup, createRateLimiter, issueUploadUrl, selectUnused } from "@/lib/uploads";

describe("checkUploadRequest", () => {
  it("accepts the five image types up to 5 MB", () => {
    for (const type of ["image/png", "image/jpeg", "image/gif", "image/webp", "image/svg+xml"]) {
      expect(checkUploadRequest({ type, size: 1000 })).toEqual({ ok: true, type, size: 1000 });
    }
    expect(checkUploadRequest({ type: "image/png", size: MAX_BYTES }).ok).toBe(true);
  });

  it("refuses big files (413), non-images (415) and nonsense sizes (400)", () => {
    expect(checkUploadRequest({ type: "image/png", size: 6 * 1024 * 1024 })).toMatchObject({ ok: false, status: 413 });
    expect(checkUploadRequest({ type: "text/html", size: 10 })).toMatchObject({ ok: false, status: 415 });
    expect(checkUploadRequest({ type: "image/png", size: 0 })).toMatchObject({ ok: false, status: 400 });
    expect(checkUploadRequest({ type: "image/png", size: "5" })).toMatchObject({ ok: false, status: 400 });
  });
});

describe("rate limit", () => {
  it("allows 10 per IP per 10 minutes, then refuses until the window passes", () => {
    const allow = createRateLimiter(10, 600_000);
    for (let i = 0; i < 10; i++) expect(allow("1.2.3.4", 1_000 + i)).toBe(true);
    expect(allow("1.2.3.4", 2_000)).toBe(false);
    expect(allow("5.6.7.8", 2_000)).toBe(true);
    expect(allow("1.2.3.4", 1_000 + 600_001)).toBe(true);
  });
});

describe("issueUploadUrl", () => {
  it("asks Pinata for a one-minute link limited to that type and size, tagged souk", async () => {
    const createSignedURL = vi.fn(async () => "https://uploads.pinata.cloud/v3/files/signed");
    const url = await issueUploadUrl({ createSignedURL } as never, { type: "image/png", size: 1234, name: "cat.png" });
    expect(url).toBe("https://uploads.pinata.cloud/v3/files/signed");
    expect(createSignedURL).toHaveBeenCalledWith({
      expires: 60,
      mimeTypes: ["image/png"],
      maxFileSize: 1234,
      name: "cat.png",
      keyvalues: { souk: "1" },
    });
  });
});

describe("selectUnused / cleanup", () => {
  const H = 3_600_000;
  const now = 100 * H;
  const pinned = [
    { id: "used-edition", cid: "bafyused", createdAt: 0 },
    { id: "used-folder", cid: "bafyfolder", createdAt: 0 },
    { id: "young", cid: "bafyyoung", createdAt: now - 10 * H },
    { id: "old-unused", cid: "bafyold", createdAt: now - 49 * H },
  ];
  const dropImages = ["ipfs://bafyused", "ipfs://bafyfolder/", "data:image/svg+xml;base64,AAAA"];

  it("unpins only uploads older than 48 h that no drop uses", () => {
    expect(selectUnused(pinned, dropImages, now)).toEqual(["old-unused"]);
  });

  it("does not treat a CID that merely shares a prefix as used", () => {
    expect(selectUnused([{ id: "x", cid: "bafyuse", createdAt: 0 }], ["ipfs://bafyused"], now)).toEqual(["x"]);
  });

  it("deletes the selected files through Pinata and reports them", async () => {
    const del = vi.fn(async () => []);
    const ids = await cleanup({ listSoukFiles: async () => pinned, delete: del } as never, dropImages, now);
    expect(ids).toEqual(["old-unused"]);
    expect(del).toHaveBeenCalledWith(["old-unused"]);
  });
});

describe("routes", () => {
  it("the cleanup cron refuses requests without the secret", async () => {
    process.env.CRON_SECRET = "s3cret";
    const { GET } = await import("@/app/api/cron/cleanup/route");
    const res = await GET(new Request("http://x/api/cron/cleanup"));
    expect(res.status).toBe(401);
    const wrong = await GET(new Request("http://x/api/cron/cleanup", { headers: { authorization: "Bearer nope" } }));
    expect(wrong.status).toBe(401);
  }, 30_000); // the first import compiles the route, which can take >5 s while fork tests load the machine

  it("upload-url validates before needing Pinata, and says when uploads aren't configured", async () => {
    delete process.env.PINATA_JWT;
    const { POST } = await import("@/app/api/upload-url/route");
    const post = (body: unknown, ip = "9.9.9.9") =>
      POST(new Request("http://x/api/upload-url", { method: "POST", body: JSON.stringify(body), headers: { "x-forwarded-for": ip } }));
    expect((await post({ type: "text/html", size: 10, name: "a.html" })).status).toBe(415);
    expect((await post({ type: "image/png", size: 10, name: "a.png" })).status).toBe(503);
    const bad = await POST(new Request("http://x/api/upload-url", { method: "POST", body: "not json" }));
    expect(bad.status).toBe(400);
  });
});
