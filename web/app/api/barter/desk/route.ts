import { barterJson, deskView } from "@/lib/barter/readApi";

/** GET -> Souk Barter's address, deployment block, ABI, offer shapes and the check() reason table. */
export function GET() {
  return barterJson(async () => deskView());
}
