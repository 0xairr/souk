import { json, listingsView } from "@/lib/readApi";
/** GET [?collection=0x…[&tokenId=N]] -> listings in trusted collections, cheapest first (price in wei). */
export function GET(req: Request) {
  const params = new URL(req.url).searchParams;
  return json(() => listingsView(params.get("collection") ?? undefined, params.get("tokenId") || undefined));
}
