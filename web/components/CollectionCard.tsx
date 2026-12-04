import type { Address } from "viem";
import { bnb, collectionLabel, meta } from "@/lib/data";
import { displayUri } from "@/lib/media";
import { collectionOkx, fmtBnb } from "@/lib/okx";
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
  const ox = label?.kind === "verified" ? await collectionOkx(c.address) : null;
  const who = label?.kind === "verified" ? (ox?.owners ? `${ox.owners.toLocaleString("en")} owners` : "Top collection") : `by ${label?.creatorHandle}.ai`;
  // a top collection with nothing listed here shows its OKX floor: the price on the label, the source below it
  const okxFloor = c.floor === null && ox?.floorBnb ? fmtBnb(ox.floorBnb) : null;
  return (
    <Piece
      href={`/c/${c.address}`}
      src={cover ?? ox?.image ?? null}
      alt={name}
      title={name}
      status={c.floor !== null ? `Floor ${bnb(c.floor)}` : (okxFloor ?? "Not listed")}
      on={c.floor !== null}
      meta={okxFloor ? `Floor on OKX · ${who}` : `${who} · ${c.listed} listed · ${c.sold} sold`}
    />
  );
}
