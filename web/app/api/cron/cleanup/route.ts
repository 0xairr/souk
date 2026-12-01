import { souk } from "@/lib/chain";
import { readerCtx } from "@/lib/server";
import { cleanup, pinataClient } from "@/lib/uploads";

/** Daily (vercel.json): unpin uploads older than 48 h that no Souk drop uses. */
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) {
    return Response.json({ error: "unauthorized" }, { status: 401 });
  }
  const pinata = pinataClient();
  if (!pinata) return Response.json({ unpinned: [], note: "uploads not configured" });
  const drops = await souk(readerCtx()).getDrops();
  const unpinned = await cleanup(pinata, drops.map((d) => d.image));
  return Response.json({ unpinned });
}
