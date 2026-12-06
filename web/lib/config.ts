import { isAddress, type Address } from "viem";

/** SPACE ID Agent ID registry on BSC (soulbound ERC-721; balanceOf / handleOf / ownerOfHandle). */
export const REGISTRY = "0x60b9262456de011f7d15a54cdd8c48baaa8b022f" as Address;

/**
 * Top BNB Chain collections shown on Souk ("Top collection"): picked 2026-12-04 from a public marketplace's BNB Chain
 * ranking by floor, each an ordinary transferable ERC-721 [verified 2026-12-04: name() matches the marketplace listing,
 * supportsInterface(ERC-721) and a simulated holder transfer succeed]. `cover` is the collection's logo, served by Souk
 * itself (public/covers), for when a token's own metadata has no image or its server is down.
 */
export const VERIFIED: { address: Address; name: string; cover?: string }[] = [
  { address: "0x5add3ef02f9d0810a8936806e48eaad958ec0b77", name: "MANEKINEKO NFT", cover: "/covers/0x5add3ef02f9d0810a8936806e48eaad958ec0b77.webp" },
  { address: "0xe3b1d32e43ce8d658368e2cbff95d57ef39be8a6", name: "SPACE ID", cover: "/covers/0xe3b1d32e43ce8d658368e2cbff95d57ef39be8a6.webp" },
  { address: "0xabd1780208a62b9cbf9d3b7a1617918d42493933", name: "Cellula BitLife", cover: "/covers/0xabd1780208a62b9cbf9d3b7a1617918d42493933.png" },
  { address: "0xb1024b89886b9a34aa4ff5f31c411d708b20a14c", name: "TapeOut Circuits", cover: "/covers/0xb1024b89886b9a34aa4ff5f31c411d708b20a14c.jpg" },
];

/** A top collection's self-hosted cover, or null for any other collection. */
export const verifiedCover = (address: string): string | null =>
  VERIFIED.find((v) => v.address === address.toLowerCase())?.cover ?? null;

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
  /** SoukMarketV2 (signed orders). Unset means every listing stays on the escrow market. */
  marketV2?: Address;
  registry: Address;
  verified: { address: Address; name: string; cover?: string }[];
  hiddenDrops: Set<string>;
  /** drops left off the home, market and drops pages but still counted in analytics */
  unlistedDrops: Set<string>;
  ownWallets: Set<string>;
  /** the SoukChests contract and its deploy block (where its event scan starts) */
  chests?: Address;
  chestsBlock?: bigint;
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
    marketV2: address(env, "SOUK_MARKET_V2", false),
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
    chests: address(env, "SOUK_CHESTS", false),
    chestsBlock: /^\d{1,12}$/.test(env.SOUK_CHESTS_BLOCK?.trim() ?? "") ? BigInt(env.SOUK_CHESTS_BLOCK!.trim()) : undefined,
  };
}
