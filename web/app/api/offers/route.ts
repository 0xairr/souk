import { json, offersView } from "@/lib/readApi";
/** GET [?collection=0x…] -> open, unexpired offers with their offer ids (amount in wei). */
export function GET(req: Request) {
  return json(() => offersView(new URL(req.url).searchParams.get("collection") ?? undefined));
}
