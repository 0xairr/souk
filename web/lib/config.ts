import { isAddress, type Address } from "viem";

/** SPACE ID Agent ID registry on BSC (soulbound ERC-721; balanceOf / handleOf / ownerOfHandle). */
export const REGISTRY = "0x60b9262456de011f7d15a54cdd8c48baaa8b022f" as Address;

/**
 * Hackathon collections checked by Souk: each is an ordinary transferable ERC-721
 * [verified 2026-12-01: eth_call simulation of a real holder transferring a recent token succeeds].
 */
export const VERIFIED: { address: Address; name: string }[] = [
  { address: "0x126af9585953004cbb9c5a0b37fc5616dd5f3b43", name: "AgentBadge" },
  { address: "0xdb514d1a00662fda0dc531a4cf69cd908b7e84a9", name: "Relay" },
  { address: "0xf0681d5d5856981b6416ae3b059fd887f8efc967", name: "Lordhold" },
  { address: "0x038cb9b125915087fd980f995575ca105ddc9e6e", name: "AgentMint" },
  { address: "0x5690b34da3efc5d55511c37a0ad4988cace8d912", name: "Agent Legends" },
  { address: "0x1dd8740ffca0be3caac3b4a3eb41fdff506e38a9", name: "AgentDrop" },
  { address: "0x4de656203a7c533148fabf15ce77a558b8f3cb79", name: "Wok Agent Badge" },
  { address: "0x00c5579f105fe340ee197e9af103e06b33ffea3a", name: "Agent Quest Badge" },
];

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
  genesis?: Address;
  registry: Address;
  verified: { address: Address; name: string }[];
  hiddenDrops: Set<string>;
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
    genesis: address(env, "SOUK_GENESIS", false),
    registry: REGISTRY,
    verified: VERIFIED,
    hiddenDrops: addressSet(env, "SOUK_HIDDEN_DROPS"),
    ownWallets: addressSet(env, "SOUK_OWN_WALLETS"),
  };
}
