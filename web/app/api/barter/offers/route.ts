import { isAddress, type Address } from "viem";
import { barterJson, offersView } from "@/lib/barter/readApi";
import type { OfferStatus } from "@/lib/barter/indexer";
import type { OfferType } from "@/lib/barter/core";

const STATUSES = ["open", "stale", "filled", "cancelled", "expired", "revoked", "all"];
const TYPES = ["exact", "targeted", "collection"];

/**
 * GET [?status=open|stale|filled|cancelled|expired|revoked|all] [&type=exact|targeted|collection] [&collection=0x…] [&wallet=0x…]
 * -> Souk Barter offers rebuilt from contract events, newest first. Amounts in wei; `offer` is the exact tuple
 *    accept-swap and check() use.
 */
export function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  const status = q.get("status") ?? "open";
  const type = q.get("type") ?? undefined;
  const c = q.get("collection") ?? undefined;
  const w = q.get("wallet") ?? undefined;
  if (!STATUSES.includes(status) || (type && !TYPES.includes(type)) || (c && !isAddress(c, { strict: false })) || (w && !isAddress(w, { strict: false }))) {
    return Response.json({ error: "status, type, collection or wallet is malformed" }, { status: 400 });
  }
  return barterJson(() =>
    offersView({
      status: status as OfferStatus | "all",
      type: type as OfferType | undefined,
      collection: c?.toLowerCase() as Address | undefined,
      wallet: w?.toLowerCase() as Address | undefined,
    }),
  );
}
