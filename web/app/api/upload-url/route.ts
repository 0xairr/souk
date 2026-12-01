import { checkUploadRequest, createRateLimiter, issueUploadUrl, pinataClient } from "@/lib/uploads";

const allow = createRateLimiter(10, 10 * 60_000);
const headers = { "cache-control": "no-store" };

/** POST {type, size, name} -> {url}: a one-minute Pinata upload link for exactly one image of that type and size. */
export async function POST(req: Request) {
  let body: { type?: unknown; size?: unknown; name?: unknown };
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: "Send JSON: {type, size, name}" }, { status: 400, headers });
  }
  const check = checkUploadRequest(body);
  if (!check.ok) return Response.json({ error: check.error }, { status: check.status, headers });
  const ip = (req.headers.get("x-forwarded-for") ?? "unknown").split(",")[0].trim();
  if (!allow(ip)) return Response.json({ error: "Too many uploads; try again in a few minutes" }, { status: 429, headers });
  const pinata = pinataClient();
  if (!pinata) return Response.json({ error: "Uploads aren't configured on this server" }, { status: 503, headers });
  const name = typeof body.name === "string" && body.name.length <= 100 ? body.name : "souk-upload";
  const url = await issueUploadUrl(pinata, { type: check.type, size: check.size, name });
  return Response.json({ url }, { headers });
}
