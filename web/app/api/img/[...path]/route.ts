// IPFS images through Souk's CDN: fetched once from the gateway, then cached forever (IPFS content never changes),
// so judging-week traffic doesn't use up the gateway quota. Served sandboxed so an SVG can never run script here.
const CID = /^(Qm[1-9A-HJ-NP-Za-km-z]{44}|b[a-z2-7]{50,100})$/;
const SEGMENT = /^[A-Za-z0-9._-]{1,128}$/;
const MAX_BYTES = 5 * 1024 * 1024;

export async function GET(_req: Request, { params }: { params: Promise<{ path: string[] }> }) {
  const path = (await params).path ?? [];
  const [cid, ...rest] = path;
  if (!cid || !CID.test(cid) || rest.length > 4 || rest.some((s) => !SEGMENT.test(s) || s === "." || s === "..")) {
    return new Response("Not an IPFS image path", { status: 400 });
  }
  const gateway = process.env.PINATA_GATEWAY || "ipfs.io";
  let res: Response;
  try {
    res = await fetch(`https://${gateway}/ipfs/${[cid, ...rest].join("/")}`, { signal: AbortSignal.timeout(10_000) });
  } catch {
    return new Response("The image gateway did not answer", { status: 504 });
  }
  if (!res.ok) return new Response("Image not found", { status: 404 });
  const type = res.headers.get("content-type") ?? "";
  if (!type.startsWith("image/")) return new Response("Not an image", { status: 415 });
  const body = await res.arrayBuffer();
  if (body.byteLength > MAX_BYTES) return new Response("Image too large", { status: 413 });
  return new Response(body, {
    headers: {
      "content-type": type,
      "cache-control": "public, max-age=31536000, immutable",
      "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; sandbox",
      "x-content-type-options": "nosniff",
    },
  });
}
