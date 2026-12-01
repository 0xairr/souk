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
  try {
    // every drop, hidden ones included; any read failure throws, so nothing is deleted on a bad RPC day
    const images = await souk(readerCtx()).getAllDropImages();
    return Response.json({ unpinned: await cleanup(pinata, images) });
  } catch (e) {
    return Response.json({ unpinned: [], error: e instanceof Error ? e.message : "cleanup failed" }, { status: 503 });
  }
}
