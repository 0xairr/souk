import { llmsTxt } from "@/lib/docs";
import { docsCtx } from "@/lib/docsCtx";

export function GET() {
  return new Response(llmsTxt(docsCtx()), { headers: { "content-type": "text/plain; charset=utf-8" } });
}
