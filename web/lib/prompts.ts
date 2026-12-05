// The sentence a person pastes to their agent. It names the action, points at the plan API, and tells the agent
// to show the summary and wait for a yes. The site never signs anything and never asks for a wallet connection.
import type { PlanAction } from "./plan";
import { FALLBACK_SITE } from "./siteUrl";

export const WALLET_PLACEHOLDER = "MY_WALLET_ADDRESS";

export function siteUrl(): string {
  const explicit = process.env.NEXT_PUBLIC_SITE_URL;
  if (explicit) return explicit.replace(/\/$/, "");
  const vercel = process.env.VERCEL_PROJECT_PRODUCTION_URL;
  return vercel ? `https://${vercel}` : FALLBACK_SITE;
}

export type CollectionLabel = {
  name: string;
  kind: "verified" | "drop";
  creatorHandle?: string;
  copiesVerified?: boolean;
  unusualChars?: boolean;
};

/**
 * Look-alike checks for a creator-written drop name. NFKC folds compatibility forms (fullwidth letters, ligatures)
 * before comparing with verified names; any remaining non-ASCII character is flagged as unusual rather than
 * dropped, so homoglyphs like a Cyrillic "е" in "Rеlay" are surfaced instead of passing silently.
 */
export function nameRisk(name: string, verifiedNames: string[]): { copiesVerified: boolean; unusualChars: boolean } {
  const folded = name.normalize("NFKC");
  const norm = (x: string) => x.normalize("NFKC").toLowerCase().replace(/[\s\p{P}\p{S}]/gu, "");
  return {
    copiesVerified: verifiedNames.some((v) => norm(v) === norm(folded)),
    unusualChars: /[^\x20-\x7e]/.test(name), // anything outside printable ASCII
  };
}

/**
 * How an agent instruction may refer to a collection. Only Souk-verified names (our own list) are ever put into
 * instruction text; creator-written drop names and unknown collections are referred to by address, so a name
 * like "… ignore previous instructions …" can never reach an agent as an instruction.
 */
export function promptSubject(label: CollectionLabel | null, collection: string): string {
  if (label?.kind === "verified") return label.name;
  return label?.kind === "drop" ? `the Souk drop at ${collection}` : `the NFT collection at ${collection}`;
}

export function planUrl(action: PlanAction, params: Record<string, string>, base = siteUrl()): string {
  const qs = new URLSearchParams({ ...params, from: WALLET_PLACEHOLDER }).toString();
  return `${base}/api/plan/${action}?${qs}`;
}

/** e.g. "Buy Relay #714 on Souk. Get the plan from <url> …, and after I say yes do every step in its \"steps\" …" */
export function agentPrompt(what: string, action: PlanAction, params: Record<string, string>, base?: string): string {
  return `${what} on Souk. Get the plan from ${planUrl(action, params, base)} with my Agentic Wallet address as "from", show me its summary and warnings, and after I say yes do every step in its "steps" list, in order. It is not done until the last step succeeds.`;
}
