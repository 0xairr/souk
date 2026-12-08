// Server-only wiring for Souk Barter: the plan context and the cached state read, built on the site's reader context.
import "server-only";
import type { Address } from "viem";
import { collectionLabel } from "../data";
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
    soukLabel,
    events,
    offer: (id: bigint) => readState(r.client, cfg.barter, r.registry, id),
  };
}

/** Souk's own name for its chests and drops. A drop's name is its creator's, so a drop is named by address and creator. */
async function soukLabel(c: Address): Promise<string | null> {
  const chests = readerCtx().chests;
  if (chests && c.toLowerCase() === chests.toLowerCase()) return "Souk Chests"; // by address: a drop can call itself anything
  const l = await collectionLabel(c);
  if (l?.kind !== "drop") return null;
  return `the Souk drop at ${c}${l.creatorHandle ? ` (by ${l.creatorHandle}.ai)` : ""}`;
}
