// Read-only against BSC mainnet (not the anvil fork): the id-range scan used by holdings() is too slow through a
// fork, which fetches every storage slot from upstream, so it is checked on the real chain instead.
import { expect, it } from "vitest";
import { createPublicClient, erc721Abi, http, type Address } from "viem";
import { bsc } from "viem/chains";
import { highestId, ownedIn } from "@/lib/chain";

const RELAY = "0xdb514d1a00662fda0dc531a4cf69cd908b7e84a9" as Address;

it("finds Relay's highest id and the current holder of #714 on mainnet", async () => {
  const client = createPublicClient({ chain: bsc, transport: http("https://bsc-rpc.publicnode.com") });
  const top = await highestId(client, RELAY);
  expect(top).toBeGreaterThanOrEqual(714);
  await expect(
    client.readContract({ address: RELAY, abi: erc721Abi, functionName: "ownerOf", args: [BigInt(top + 1)] }),
  ).rejects.toThrow();
  const holder = await client.readContract({ address: RELAY, abi: erc721Abi, functionName: "ownerOf", args: [714n] });
  expect(await ownedIn(client, RELAY, holder, 0, top)).toContain(714n);
});
