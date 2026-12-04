import { Piece } from "./Piece";

/** Plain data for one listing card, so the same card renders on the server and inside the market sort. */
export type Tile = {
  key: string;
  href: string;
  name: string;
  image: string | null;
  price: string; // e.g. "0.02 BNB"
  priceWei: string;
  collection: string; // address
  collectionName: string;
  tokenId: string;
  kind: "verified" | "drop" | "unchecked";
  seller: string; // "alice.ai" or a short address
  reserved: boolean;
};

/** A listing hung on the wall: art, "Collection #id", the price, and who is selling. */
export function ListingTile({ t }: { t: Tile }) {
  const vouch = t.kind === "verified" ? "Top collection" : t.kind === "drop" ? "Souk drop" : "Not checked";
  return (
    <Piece
      href={t.href}
      src={t.image}
      alt={t.name}
      title={
        <>
          {t.collectionName} <i>#{t.tokenId}</i>
        </>
      }
      status={t.price}
      on
      meta={`${t.seller} · ${t.reserved ? "Reserved for one .ai name" : vouch}`}
    />
  );
}
