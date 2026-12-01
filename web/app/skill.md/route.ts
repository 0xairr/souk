import { skillMd } from "@/lib/docs";
import { docsCtx } from "@/lib/docsCtx";

export function GET() {
  return new Response(skillMd(docsCtx()), { headers: { "content-type": "text/markdown; charset=utf-8" } });
}
