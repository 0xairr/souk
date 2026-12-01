// Helpers for fork tests: clients pointed at the anvil fork and impersonation of real BSC addresses.
import { inject } from "vitest";
import { createPublicClient, createTestClient, createWalletClient, http, parseEther, type Address } from "viem";
import { bsc } from "viem/chains";
import { VERIFIED } from "@/lib/config";
import type { ReaderCtx } from "@/lib/chain";

export const RELAY = "0xdb514d1a00662fda0dc531a4cf69cd908b7e84a9" as Address;
export const AGENTBADGE = "0x126af9585953004cbb9c5a0b37fc5616dd5f3b43" as Address;
export const AGENT_AI = "0x17151e925274e878912d339760132e966dee67c3" as Address; // handle "agent"
export const OTHER_AI = "0x5e3fbbc8d260a63c9fe19cbbb0a9d5792c3375ea" as Address;

export function forkClient() {
  return createPublicClient({ chain: bsc, transport: http(inject("FORK_RPC")) });
}

export function forkCtx(): ReaderCtx {
  return {
    client: forkClient(),
    market: inject("FORK_MARKET"),
    launchpad: inject("FORK_LAUNCHPAD"),
    registry: "0x60b9262456de011f7d15a54cdd8c48baaa8b022f",
    verified: VERIFIED,
    hiddenDrops: new Set(),
  };
}

/** A wallet client that sends as `who` (anvil impersonation), funded with 10 BNB. */
export async function impersonate(who: Address) {
  const test = createTestClient({ mode: "anvil", chain: bsc, transport: http(inject("FORK_RPC")) });
  await test.impersonateAccount({ address: who });
  await test.setBalance({ address: who, value: parseEther("10") });
  return createWalletClient({ account: who, chain: bsc, transport: http(inject("FORK_RPC")) });
}
