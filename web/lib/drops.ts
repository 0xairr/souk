// Souk has three launchpads: v1 (2026-12-02, retired), v2 (team reserve + optional reveal, retired) and v3 (current:
// no stored minter names, cheaper mints). Drops from all three are real Souk drops. v1's info() lacks the reserve and
// reveal fields, so it is read with its own ABI and filled in with "no reserve, not revealable"; v2 and v3 share one
// info() layout. v1 and v2 store each token's minter name (minterHandleOf); v3 doesn't, so its minters come from events.
import type { Address, PublicClient } from "viem";
import { soukDropAbi, soukLaunchpadAbi } from "./abi";
import { soukDropV1Abi } from "./abiV1";

export type Version = 1 | 2 | 3;
export type LaunchpadRef = { address: Address; version: Version };
type Ctx = { client: PublicClient; launchpad: Address; launchpadV1?: Address; launchpadV2?: Address };

/** Oldest first, so drops come out in creation order. */
export function launchpads(ctx: Ctx): LaunchpadRef[] {
  return [
    ...(ctx.launchpadV1 ? [{ address: ctx.launchpadV1, version: 1 as const }] : []),
    ...(ctx.launchpadV2 ? [{ address: ctx.launchpadV2, version: 2 as const }] : []),
    { address: ctx.launchpad, version: 3 as const },
  ];
}

// Being a drop never changes once true, so positives are cached for the life of the process.
const known = new Map<string, Version>();

/** Which launchpad made `c`, or null if it isn't a Souk drop. */
export async function dropVersion(ctx: Ctx, c: Address): Promise<Version | null> {
  const key = c.toLowerCase();
  const hit = known.get(key);
  if (hit) return hit;
  for (const lp of launchpads(ctx)) {
    if (await ctx.client.readContract({ address: lp.address, abi: soukLaunchpadAbi, functionName: "isDrop", args: [c] })) {
      known.set(key, lp.version);
      return lp.version;
    }
  }
  return null;
}

export function rememberVersion(c: Address, v: Version) {
  known.set(c.toLowerCase(), v);
}

export const isSoukDrop = async (ctx: Ctx, c: Address) => (await dropVersion(ctx, c)) !== null;

/** A drop's info() in the v2 shape, whichever launchpad made it. */
export async function readDropInfo(client: PublicClient, address: Address, version: Version) {
  if (version === 1) {
    const i = await client.readContract({ address, abi: soukDropV1Abi, functionName: "info" });
    return { ...i, reserve: 0, reserveMinted: 0, revealable: false, revealed: false };
  }
  return client.readContract({ address, abi: soukDropAbi, functionName: "info" });
}
