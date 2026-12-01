import { loadConfig } from "./config";
import type { DocsCtx } from "./docs";
import { siteUrl } from "./prompts";

export function docsCtx(): DocsCtx {
  const c = loadConfig();
  return { site: siteUrl(), market: c.market, launchpad: c.launchpad, genesis: c.genesis };
}
