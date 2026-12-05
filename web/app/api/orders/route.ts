import { createRateLimiter } from "@/lib/uploads";
import { forgetListings } from "@/lib/data";
import { jsonOrderFields } from "@/lib/orders";
import { openOrders, submitOrder } from "@/lib/readApi";

const allow = createRateLimiter(20, 10 * 60_000);
const read = { "cache-control": "public, max-age=15" };
const headers = { "cache-control": "no-store" };

/** GET [?collection=0x…[&tokenId=N]] -> signed listings that can actually be filled right now. */
export async function GET(req: Request) {
  // An empty ?collection= means no filter, not "no collection matches".
  const params = new URL(req.url).searchParams;
  const collection = params.get("collection") || undefined;
  try {
    const open = await openOrders(collection, params.get("tokenId") || undefined);
    return Response.json(
      open.map((o) => ({ ...jsonOrderFields(o.order), signature: o.signature })),
      { headers: read },
    );
  } catch {
    // Same wording the other read views use: never hand a visitor an internal error string.
    return Response.json({ error: "Listings could not be read right now; try again shortly" }, { status: 503, headers: read });
  }
}

/**
 * POST {order, signature} -> {ok: true}: add a listing the seller signed.
 * The signature is checked against `order.seller` before anything is stored, so a listing can
 * never be posted in someone else's name.
 */
export async function POST(req: Request) {
  const ip = (req.headers.get("x-forwarded-for") ?? "unknown").split(",")[0].trim();
  if (!allow(ip)) {
    return Response.json({ error: "Too many listings; try again in a few minutes" }, { status: 429, headers });
  }
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: "Send JSON: {order, signature}" }, { status: 400, headers });
  }
  let result;
  try {
    result = await submitOrder(body);
  } catch {
    // A chain or index failure. Same fixed wording as the read views; never an internal error string,
    // and always the {error} JSON an agent expects rather than a framework 500 page.
    return Response.json({ error: "The listing could not be saved right now; try again shortly" }, { status: 503, headers });
  }
  if (!result.ok) return Response.json({ error: result.error }, { status: result.status, headers });
  forgetListings();
  return Response.json({ ok: true }, { headers });
}
