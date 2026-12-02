import { collectionsView, json } from "@/lib/readApi";
/** GET -> collections Souk vouches for: the verified hackathon collections and visible Souk drops. */
export function GET() {
  return json(collectionsView);
}
