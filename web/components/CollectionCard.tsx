import Link from "next/link";
import type { Address } from "viem";
import { bnb, collectionLabel, meta } from "@/lib/data";
import { displayUri } from "@/lib/media";
import { StarMark } from "./Icons";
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

/** A collection: cover art, name, who vouches for it, floor price and activity. */
export async function CollectionCard({ c }: { c: CollectionSummary }) {
  const label = await collectionLabel(c.address);
  const name = label?.name ?? "Unverified collection";
  // cover art: the cheapest listing, else a drop's own art, else the collection's token #1 (verified ones only)
  const cover =
    c.coverTokenId !== null
      ? ((await meta(c.address, c.coverTokenId))?.image ?? null)
      : c.dropImage
        ? displayUri(c.dropImage)
        : label?.kind === "verified"
          ? ((await meta(c.address, 1n))?.image ?? null)
          : null;
  return (
    <Link className="card" href={`/c/${c.address}`}>
      <NftImage src={cover} alt={name} size="large" />
      <div className="card-body">
        <h3>{name}</h3>
        <span className={`badge${label?.kind === "verified" ? "" : " badge--plain"}`}>
          {label?.kind === "verified" ? (
            <>
              <StarMark /> Verified collection
            </>
          ) : (
            `Souk drop by ${label?.creatorHandle}.ai`
          )}
        </span>
        <p>
          {c.floor === null ? "Nothing listed" : `From ${bnb(c.floor)}`} · {c.listed} listed · {c.sold} sold
        </p>
      </div>
    </Link>
  );
}
