import { json, listingsView } from "@/lib/readApi";
/** GET [?collection=0x…] -> listings in trusted collections, cheapest first (price in wei). */
export function GET(req: Request) {
  return json(() => listingsView(new URL(req.url).searchParams.get("collection") ?? undefined));
}
