// Server-only wiring: the reader context for the live chain, built from environment variables.
import "server-only";
import { createPublicClient, http } from "viem";
import { bsc } from "viem/chains";
import { loadConfig } from "./config";
import type { ReaderCtx } from "./chain";

let cached: ReaderCtx | undefined;

export function readerCtx(): ReaderCtx {
  if (cached) return cached;
  const c = loadConfig();
  cached = {
    client: createPublicClient({ chain: bsc, transport: http(c.rpcUrl, { timeout: 20_000 }) }),
    market: c.market,
    marketV2: c.marketV2,
    launchpad: c.launchpad,
    launchpadV1: c.launchpadV1,
    launchpadV2: c.launchpadV2,
    launchpadBlock: c.launchpadBlock,
    registry: c.registry,
    verified: c.verified,
    hiddenDrops: c.hiddenDrops,
    chests: c.chests,
  };
  return cached;
}
