import type { Address } from "viem";
import { verifiedCover } from "@/lib/config";
import { bnb, collectionLabel, meta } from "@/lib/data";
import { displayUri } from "@/lib/media";
import { Piece } from "./Piece";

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

/** A collection on the wall: cover art, name, floor price, and who vouches for it. */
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
  const who = label?.kind === "verified" ? "Top collection" : `by ${label?.creatorHandle}.ai`;
  return (
    <Piece
      href={`/c/${c.address}`}
      src={cover ?? verifiedCover(c.address)}
      alt={name}
      title={name}
      status={c.floor !== null ? `Floor ${bnb(c.floor)}` : "Not listed"}
      on={c.floor !== null}
      meta={`${who} · ${c.listed} listed · ${c.sold} sold`}
    />
  );
}
