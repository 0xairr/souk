import { isAddress, type Address } from "viem";

/** SPACE ID Agent ID registry on BSC (soulbound ERC-721; balanceOf / handleOf / ownerOfHandle). */
export const REGISTRY = "0x60b9262456de011f7d15a54cdd8c48baaa8b022f" as Address;

/**
 * Collections Souk vouches for ("Verified"). Curated by the team. Empty until the team's list is in: only Souk drops show.
 * Each entry must be an ordinary transferable ERC-721, checked on-chain before it is added.
 */
export const VERIFIED: { address: Address; name: string }[] = [];

export class ConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ConfigError";
  }
}

export type SoukConfig = {
  chainId: 56;
  rpcUrl: string;
  market: Address;
  launchpad: Address;
  launchpadV1?: Address;
  launchpadV2?: Address;
  launchpadBlock?: bigint;
  genesis?: Address;
  registry: Address;
  verified: { address: Address; name: string }[];
  hiddenDrops: Set<string>;
  /** drops left off the home, market and drops pages but still counted in analytics */
  unlistedDrops: Set<string>;
  ownWallets: Set<string>;
};

type Env = Record<string, string | undefined>;

function address(env: Env, key: string, required: true): Address;
function address(env: Env, key: string, required: false): Address | undefined;
function address(env: Env, key: string, required: boolean): Address | undefined {
  const raw = env[key]?.trim();
  if (!raw) {
    if (required) throw new ConfigError(`${key} missing`);
    return undefined;
  }
  if (!isAddress(raw, { strict: false })) throw new ConfigError(`${key} is not an address`);
  return raw.toLowerCase() as Address;
}

function addressSet(env: Env, key: string): Set<string> {
  const out = new Set<string>();
  for (const part of (env[key] ?? "").split(",")) {
    const a = part.trim();
    if (!a) continue;
    if (!isAddress(a, { strict: false })) throw new ConfigError(`${key} contains a non-address: ${a}`);
    out.add(a.toLowerCase());
  }
  return out;
}

export function loadConfig(env: Env = process.env): SoukConfig {
  return {
    chainId: 56,
    rpcUrl: env.SOUK_RPC_URL?.trim() || "https://bsc-rpc.publicnode.com",
    market: address(env, "SOUK_MARKET", true),
    launchpad: address(env, "SOUK_LAUNCHPAD", true),
    launchpadV1: address(env, "SOUK_LAUNCHPAD_V1", false),
    launchpadV2: address(env, "SOUK_LAUNCHPAD_V2", false),
    launchpadBlock: /^\d{1,12}$/.test(env.SOUK_LAUNCHPAD_BLOCK?.trim() ?? "") ? BigInt(env.SOUK_LAUNCHPAD_BLOCK!.trim()) : undefined,
    genesis: address(env, "SOUK_GENESIS", false),
    registry: REGISTRY,
    verified: VERIFIED,
    hiddenDrops: addressSet(env, "SOUK_HIDDEN_DROPS"),
    unlistedDrops: addressSet(env, "SOUK_UNLISTED_DROPS"),
    ownWallets: addressSet(env, "SOUK_OWN_WALLETS"),
  };
}
