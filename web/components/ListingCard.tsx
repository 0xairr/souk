import Link from "next/link";
import type { Listing } from "@/lib/chain";
import { bnb, collectionLabel, handleOf, meta, short } from "@/lib/data";
import { NftImage } from "./NftImage";

/** A market stall: the NFT in its arch, a painted sign with name, seller and price. */
export async function ListingCard({ listing }: { listing: Listing }) {
  const [label, m, seller] = await Promise.all([
    collectionLabel(listing.collection),
    meta(listing.collection, listing.tokenId),
    handleOf(listing.seller),
  ]);
  const name = `${label?.name ?? "Unverified collection"} #${listing.tokenId}`;
  return (
    <Link className="stall" href={`/c/${listing.collection}/${listing.tokenId}`}>
      <NftImage src={label ? (m?.image ?? null) : null} alt={name} />
      <div className="sign">
        <span className="sign-name">{name}</span>
        <span className="sign-price">{bnb(listing.price)}</span>
        <span className="sign-seller">{seller ? `by ${seller}.ai` : short(listing.seller)}</span>
        {label?.kind === "drop" && <span className="sign-reserved">Souk drop by {label.creatorHandle}.ai</span>}
        {listing.reservedFor !== "0x0000000000000000000000000000000000000000000000000000000000000000" && (
          <span className="sign-reserved">Reserved for one .ai name</span>
        )}
      </div>
    </Link>
  );
}
