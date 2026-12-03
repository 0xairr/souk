import type { Address } from "viem";
import type { CollectionSummary } from "@/components/CollectionCard";
import { VERIFIED } from "./config";
import { allSalesEver, collectionLabel, listedDrops, listings } from "./data";
import { loadConfig } from "./config";

/** Leaves out items in unlisted drops (they stay in analytics only). */
export const shown = <T extends { collection: Address }>(items: T[]): T[] => {
  const unlisted = loadConfig().unlistedDrops;
  return items.filter((i) => !unlisted.has(i.collection));
};

/** Only items in collections Souk can label (verified ones and Souk drops). */
export async function trusted<T extends { collection: Address }>(items: T[]): Promise<T[]> {
  const labels = await Promise.all(items.map((i) => collectionLabel(i.collection)));
  return items.filter((_, i) => labels[i] !== null);
}

/**
 * One summary per collection: the verified hackathon collections and every visible Souk drop, with floor, listed
 * and sold counts. Collections with listings come first (cheapest floor first), then the rest by sales.
 */
export async function collectionSummaries(): Promise<CollectionSummary[]> {
  const [allListings, allDrops, allSold] = await Promise.all([listings(), listedDrops(), allSalesEver()]);
  const [onMarket, sold] = await Promise.all([trusted(allListings), trusted(allSold)]);
  const out: CollectionSummary[] = [
    ...VERIFIED.map((v) => ({ address: v.address, dropImage: undefined as string | undefined })),
    ...allDrops.map((d) => ({ address: d.address, dropImage: d.perTokenImage ? `${d.image}1${d.imageExt}` : d.image })),
  ].map(({ address, dropImage }) => {
    const mine = onMarket.filter((l) => l.collection === address);
    const low = mine.reduce<(typeof mine)[number] | null>((m, l) => (m === null || l.price < m.price ? l : m), null);
    return { address, dropImage, floor: low?.price ?? null, listed: mine.length, sold: sold.filter((x) => x.collection === address).length, coverTokenId: low?.tokenId ?? null };
  });
  return out.sort((a, b) =>
    a.floor !== null && b.floor !== null ? (a.floor < b.floor ? -1 : a.floor > b.floor ? 1 : 0) : a.floor !== null ? -1 : b.floor !== null ? 1 : b.sold - a.sold,
  );
}
