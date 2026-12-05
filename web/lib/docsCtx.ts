import { loadConfig } from "./config";
import type { DocsCtx } from "./docs";
import { siteUrl } from "./prompts";

export function docsCtx(): DocsCtx {
  const c = loadConfig();
  return {
    site: siteUrl(),
    market: c.market,
    marketV2: c.marketV2,
    chests: c.chests,
    launchpad: c.launchpad,
    launchpadV1: c.launchpadV1,
    launchpadV2: c.launchpadV2,
    genesis: c.genesis,
  };
}
