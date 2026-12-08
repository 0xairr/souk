import type { NextRequest } from "next/server";
import { plan, PlanInputError } from "@/lib/plan";
import { readerCtx } from "@/lib/server";
import { BARTER_ACTIONS, planBarter } from "@/lib/barter/plan";
import { BarterInputError } from "@/lib/barter/core";
import { barterCtx } from "@/lib/barter/server";

// Plans read live chain state, so they are never cached.
export async function GET(req: NextRequest, { params }: { params: Promise<{ action: string }> }) {
  const { action } = await params;
  const headers = { "cache-control": "no-store" };
  try {
    if ((BARTER_ACTIONS as readonly string[]).includes(action)) {
      const ctx = barterCtx();
      if (!ctx) {
        return Response.json({ ok: false, action, code: "NOT_DEPLOYED", error: "Souk Barter is not deployed yet." }, { status: 503, headers });
      }
      return Response.json(await planBarter(ctx, action, req.nextUrl.searchParams), { headers });
    }
    return Response.json(await plan(readerCtx(), action, req.nextUrl.searchParams), { headers });
  } catch (e) {
    if (e instanceof PlanInputError || e instanceof BarterInputError) {
      return Response.json({ ok: false, action, code: "BAD_PARAMS", error: e.message }, { status: 400, headers });
    }
    // Anything else is the chain (or our RPC) failing; say so in JSON so the agent can retry.
    console.error(`plan ${action} failed`, e);
    return Response.json(
      { ok: false, action, code: "CHAIN_UNAVAILABLE", error: "BNB Chain could not be read right now. Try again in a minute." },
      { status: 503, headers: { ...headers, "retry-after": "30" } },
    );
  }
}
