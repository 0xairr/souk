import { isAddress, type Address } from "viem";
import { barterJson, forWalletView } from "@/lib/barter/readApi";

/** GET ?wallet=0x… -> open offers targeted at the wallet, offers for NFTs it holds, and offers it made. Address only, never a name. */
export function GET(req: Request) {
  const w = new URL(req.url).searchParams.get("wallet");
  if (!w || !isAddress(w, { strict: false })) return Response.json({ error: "wallet must be a 0x address" }, { status: 400 });
  return barterJson(() => forWalletView(w.toLowerCase() as Address));
}
