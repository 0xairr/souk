import { isAddress, type Address } from "viem";
import { barterJson, signalsView } from "@/lib/barter/readApi";

/** GET [?collection=0x…][&tokenId=N] -> current "open to offers" posts (author still owns the NFT) with the offers each received. */
export function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  const c = q.get("collection");
  const t = q.get("tokenId");
  if ((c && !isAddress(c, { strict: false })) || (t && !/^\d{1,78}$/.test(t))) {
    return Response.json({ error: "collection or tokenId is malformed" }, { status: 400 });
  }
  return barterJson(() => signalsView({ collection: c?.toLowerCase() as Address | undefined, tokenId: t ? BigInt(t) : undefined }));
}
