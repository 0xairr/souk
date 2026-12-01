import { isAddress, type Address } from "viem";
import { holdings } from "@/lib/data";
import { createRateLimiter } from "@/lib/uploads";

const allow = createRateLimiter(20, 10 * 60_000);
const headers = { "cache-control": "no-store" };

/**
 * GET ?wallet=0x… -> the caller's NFTs in verified collections and Souk drops: [{collection, tokenId}].
 * Takes an address only, never a .ai name: Souk never looks up someone's wallet by name.
 */
export async function GET(req: Request) {
  const wallet = new URL(req.url).searchParams.get("wallet")?.trim() ?? "";
  if (!isAddress(wallet, { strict: false })) {
    return Response.json({ error: "wallet must be a 0x address (names are not accepted)" }, { status: 400, headers });
  }
  const ip = (req.headers.get("x-forwarded-for") ?? "unknown").split(",")[0].trim();
  if (!allow(ip)) return Response.json({ error: "Too many requests; try again in a few minutes" }, { status: 429, headers });
  try {
    const held = await holdings(wallet.toLowerCase() as Address);
    return Response.json(held.map((h) => ({ collection: h.collection, tokenId: h.tokenId.toString() })), { headers });
  } catch {
    return Response.json({ error: "The chain could not be read right now; try again shortly" }, { status: 503, headers });
  }
}
