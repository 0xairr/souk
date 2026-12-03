import { expect, it } from "vitest";
import { encodeAbiParameters, erc721Abi, parseEther, zeroHash } from "viem";
import { soukDropAbi, soukLaunchpadAbi, soukMarketAbi } from "@/lib/abi";
import { collectionFloor, souk } from "@/lib/chain";
import { AGENT_AI, OTHER_AI, RELAY, forkClient, forkCtx, impersonate } from "./anvil";

it("reads a real Relay listing, its sale and the buyer's holdings from the fork", async (t) => {
  const client = forkClient();
  const ctx = forkCtx();
  const reader = souk(ctx);
  const holder = await client.readContract({ address: RELAY, abi: erc721Abi, functionName: "ownerOf", args: [714n] });
  if (!(await reader.handleOf(holder))) t.skip();

  // fork state is shared by every fork test file, so counts are relative
  const listedBefore = (await reader.getListings()).length;
  const soldBefore = (await reader.getSales()).length;

  const price = parseEther("0.01");
  const seller = await impersonate(holder);
  const listData = encodeAbiParameters(
    [{ type: "uint8" }, { type: "uint256" }, { type: "bytes32" }],
    [1, price, zeroHash],
  );
  const listed = await client.waitForTransactionReceipt({
    hash: await seller.writeContract({
      address: RELAY,
      abi: erc721Abi,
      functionName: "safeTransferFrom",
      args: [holder, ctx.market, 714n, listData],
    }),
  });
  expect(listed.status).toBe("success");

  const listings = await reader.getListings();
  expect(listings).toHaveLength(listedBefore + 1);
  expect(listings.find((l) => l.collection === RELAY && l.tokenId === 714n)).toMatchObject({ collection: RELAY, tokenId: 714n, seller: holder.toLowerCase(), price });
  expect(collectionFloor(listings, RELAY)).toBe(price);
  expect(collectionFloor(listings, AGENT_AI)).toBeNull();
  expect(await reader.shopListings((await reader.handleOf(holder))!)).toContainEqual(
    expect.objectContaining({ collection: RELAY, tokenId: 714n }),
  );

  // the buyer must not be the seller (fork state is shared, so the holder may already be AGENT_AI)
  const buyerAddr = holder.toLowerCase() === AGENT_AI ? OTHER_AI : AGENT_AI;
  const buyer = await impersonate(buyerAddr);
  const bought = await client.waitForTransactionReceipt({
    hash: await buyer.writeContract({
      address: ctx.market,
      abi: soukMarketAbi,
      functionName: "buy",
      args: [RELAY, 714n],
      value: price,
    }),
  });
  expect(bought.status).toBe("success");

  expect(await reader.getListings()).toHaveLength(listedBefore);
  expect(await reader.getSales()).toHaveLength(soldBefore + 1);
  const sales = await reader.getSales(1);
  expect(sales[0]).toMatchObject({ collection: RELAY, tokenId: 714n, buyer: buyerAddr, price, viaOffer: false });
  expect(await reader.handleOf(AGENT_AI)).toBe("agent");
  expect(await reader.handleOf("0x000000000000000000000000000000000000dEaD")).toBeNull();
});

it("lists a fresh Souk drop and finds a minter's token in their holdings", async () => {
  const client = forkClient();
  const ctx = forkCtx();
  const reader = souk(ctx);
  const creator = await impersonate(AGENT_AI);
  const config = {
    name: "Fork Cats",
    symbol: "FCAT",
    description: "Created on a local fork.",
    image: "ipfs://bafyforkcats",
    imageExt: "",
    perTokenImage: false,
    maxSupply: 10,
    perPerson: 1,
    price: 0n,
    start: 0n,
    end: 0n,
    allowlist: [],
    phases: [], reserve: 0, revealable: false,
  } as const;
  await client.waitForTransactionReceipt({
    hash: await creator.writeContract({ address: ctx.launchpad, abi: soukLaunchpadAbi, functionName: "createDrop", args: [config] }),
  });
  const drops = await reader.getDrops();
  const drop = drops.find((d) => d.name === "Fork Cats");
  expect(drop).toMatchObject({ creatorHandle: "agent", maxSupply: 10, totalMinted: 0, allowlistOnly: false });

  const minter = await impersonate(OTHER_AI);
  await client.waitForTransactionReceipt({
    hash: await minter.writeContract({ address: drop!.address, abi: soukDropAbi, functionName: "mint", args: [1n] }),
  });
  expect(await reader.getDropMinters(drop!.address)).toEqual([await reader.handleOf(OTHER_AI)]);
  expect(await reader.holdings(OTHER_AI, [drop!.address])).toEqual([{ collection: drop!.address, tokenId: 1n }]);

  const hidden = souk({ ...ctx, hiddenDrops: new Set([drop!.address]) });
  expect((await hidden.getDrops()).find((d) => d.address === drop!.address)).toBeUndefined();
});
