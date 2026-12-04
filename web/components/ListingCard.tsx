import type { Listing } from "@/lib/chain";
import { bnb, collectionLabel, handleOf, meta, short } from "@/lib/data";
import { collectionOkx } from "@/lib/okx";
import { ListingTile, type Tile } from "./ListingTile";

const ZERO = `0x${"0".repeat(64)}`;

/** Everything a listing card shows, read from the chain (images only for collections Souk vouches for). */
export async function toTile(l: Listing): Promise<Tile> {
  const [label, seller] = await Promise.all([collectionLabel(l.collection), handleOf(l.seller)]);
  const m = label ? await meta(l.collection, l.tokenId) : null;
  const collectionName = label?.name ?? "Unverified collection";
  return {
    key: `${l.collection}-${l.tokenId}`,
    href: `/c/${l.collection}/${l.tokenId}`,
    name: `${collectionName} #${l.tokenId}`,
    image: m?.image ?? (label?.kind === "verified" ? ((await collectionOkx(l.collection))?.image ?? null) : null),
    price: bnb(l.price),
    priceWei: l.price.toString(),
    collection: l.collection,
    collectionName,
    tokenId: l.tokenId.toString(),
    kind: label?.kind ?? "unchecked",
    seller: seller ? `${seller}.ai` : short(l.seller),
    reserved: l.reservedFor !== ZERO,
  };
}

export async function ListingCard({ listing }: { listing: Listing }) {
  return <ListingTile t={await toTile(listing)} />;
}
