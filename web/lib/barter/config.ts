// Souk Barter settings from the environment. SOUK_BARTER is the deployed contract (from
// contracts/deployments/56-barter.json after the deploy). The book is read from contract state, so no start block or
// log RPC is needed.
import { isAddress, type Address } from "viem";

export type BarterConfig = { barter: Address };

export class BarterConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "BarterConfigError";
  }
}

export function loadBarterConfig(env: Record<string, string | undefined> = process.env): BarterConfig | null {
  const raw = env.SOUK_BARTER?.trim();
  if (!raw) return null; // Barter not deployed yet: pages say so, APIs answer 503
  if (!isAddress(raw, { strict: false })) throw new BarterConfigError("SOUK_BARTER is not an address");
  return { barter: raw.toLowerCase() as Address };
}
