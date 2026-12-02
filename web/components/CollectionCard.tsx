import Link from "next/link";
import type { Address } from "viem";
import { bnb, collectionLabel, meta } from "@/lib/data";
import { displayUri } from "@/lib/media";
import { NftImage } from "./NftImage";

export type CollectionSummary = {
  address: Address;
  floor: bigint | null;
  listed: number;
  sold: number;
  /** cheapest listed token, used for the cover art */
  coverTokenId: bigint | null;
  /** a drop's own art, used when nothing is listed */
  dropImage?: string;
};

/** A collection's stall: cover art, name, who vouches for it, floor price and activity. */
export async function CollectionCard({ c }: { c: CollectionSummary }) {
  const label = await collectionLabel(c.address);
  const name = label?.name ?? "Unverified collection";
  const cover =
    c.coverTokenId !== null ? ((await meta(c.address, c.coverTokenId))?.image ?? null) : c.dropImage ? displayUri(c.dropImage) : null;
  return (
    <Link className="stall" href={`/c/${c.address}`}>
      <NftImage src={cover} alt={name} />
      <div className="sign">
        <span className="sign-name">{name}</span>
        <span className="sign-price">{c.floor === null ? "Nothing listed" : `From ${bnb(c.floor)}`}</span>
        <span className="sign-seller">
          {label?.kind === "drop" ? `Souk drop by ${label.creatorHandle}.ai` : "Verified collection"}
        </span>
        <span className="sign-reserved">{`${c.listed} listed, ${c.sold} sold`}</span>
      </div>
    </Link>
  );
}
