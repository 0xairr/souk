import { expect, inject, it } from "vitest";
import { createPublicClient, http } from "viem";
import { soukLaunchpadAbi, soukMarketAbi } from "@/lib/abi";
import { REGISTRY } from "@/lib/config";

it("the fork runs Souk wired to the real Agent ID registry", async () => {
  const client = createPublicClient({ transport: http(inject("FORK_RPC")) });
  const marketRegistry = await client.readContract({
    address: inject("FORK_MARKET"),
    abi: soukMarketAbi,
    functionName: "registry",
  });
  const launchpadRegistry = await client.readContract({
    address: inject("FORK_LAUNCHPAD"),
    abi: soukLaunchpadAbi,
    functionName: "registry",
  });
  expect(marketRegistry.toLowerCase()).toBe(REGISTRY);
  expect(launchpadRegistry.toLowerCase()).toBe(REGISTRY);
  expect(await client.getChainId()).toBe(56);
});
