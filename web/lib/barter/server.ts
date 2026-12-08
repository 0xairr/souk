// Server-only wiring for Souk Barter: the plan context and the cached state read, built on the site's reader context.
import "server-only";
import { readerCtx } from "../server";
import { loadBarterConfig } from "./config";
import { barterState, readState } from "./indexer";
import type { BarterCtx } from "./plan";

export function barterConfig() {
  return loadBarterConfig();
}

/** The offer book and signals, read from SoukBarter's state (cached a few seconds). */
export function events() {
  const cfg = loadBarterConfig();
  if (!cfg) throw new Error("SOUK_BARTER is not set");
  const r = readerCtx();
  return barterState(r.client, cfg.barter, r.registry);
}

export function barterCtx(): BarterCtx | null {
  const cfg = loadBarterConfig();
  if (!cfg) return null;
  const r = readerCtx();
  return {
    client: r.client,
    barter: cfg.barter,
    registry: r.registry,
    verified: r.verified,
    events,
    offer: (id: bigint) => readState(r.client, cfg.barter, r.registry, id),
  };
}
