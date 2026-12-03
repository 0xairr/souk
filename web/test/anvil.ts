// Helpers for fork tests: clients pointed at the anvil fork and impersonation of real BSC addresses.
import { inject } from "vitest";
import { createPublicClient, createTestClient, createWalletClient, http, parseEther, type Address } from "viem";
import { bsc } from "viem/chains";

/** Real BSC collections used as fork-test fixtures (the hackathon set Souk first listed). */
export const FIXTURE_COLLECTIONS: { address: Address; name: string }[] = [
  { address: "0x126af9585953004cbb9c5a0b37fc5616dd5f3b43", name: "AgentBadge" },
  { address: "0xdb514d1a00662fda0dc531a4cf69cd908b7e84a9", name: "Relay" },
  { address: "0xf0681d5d5856981b6416ae3b059fd887f8efc967", name: "Lordhold" },
  { address: "0x038cb9b125915087fd980f995575ca105ddc9e6e", name: "AgentMint" },
  { address: "0x5690b34da3efc5d55511c37a0ad4988cace8d912", name: "Agent Legends" },
  { address: "0x1dd8740ffca0be3caac3b4a3eb41fdff506e38a9", name: "AgentDrop" },
  { address: "0x4de656203a7c533148fabf15ce77a558b8f3cb79", name: "Wok Agent Badge" },
  { address: "0x00c5579f105fe340ee197e9af103e06b33ffea3a", name: "Agent Quest Badge" },
];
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
    verified: FIXTURE_COLLECTIONS,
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
