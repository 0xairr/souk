import Link from "next/link";
import { DropIcon, LockIcon, StarMark } from "./Icons";
import { NftImage } from "./NftImage";

/** Plain data for one listing card, so the same card renders on the server and inside the market filter. */
export type Tile = {
  key: string;
  href: string;
  name: string;
  image: string | null;
  price: string; // e.g. "0.02 BNB"
  priceWei: string;
  collection: string; // address
  collectionName: string;
  kind: "verified" | "drop" | "unchecked";
  seller: string; // "alice.ai" or a short address
  reserved: boolean;
};

/** A listing card whose top edge carries the seller's .ai name on a tab, with a round badge cut out at the right. */
export function ListingTile({ t }: { t: Tile }) {
  const badge = t.reserved ? (
    <LockIcon />
  ) : t.kind === "verified" ? (
    <StarMark />
  ) : t.kind === "drop" ? (
    <DropIcon />
  ) : null;
  const badgeLabel = t.reserved ? "Reserved for one .ai name" : t.kind === "verified" ? "Verified collection" : t.kind === "drop" ? "Souk drop" : "";
  return (
    <Link className="card tcard" href={t.href}>
      <span className="tcard-top">
        <span className="tcard-tab">
          <span className="avatar">{t.seller.replace(/^0x/, "")[0]}</span>
          <span className="tcard-who">{t.seller}</span>
        </span>
        {badge && (
          <span className="tcard-dot" title={badgeLabel} aria-label={badgeLabel}>
            {badge}
          </span>
        )}
      </span>
      <div className="tcard-body">
        <div style={{ position: "relative" }}>
          <NftImage src={t.image} alt={t.name} />
          <span className="strip">
            <b>{t.price}</b>
            {t.reserved ? <span className="res">Reserved</span> : null}
          </span>
        </div>
        <div className="card-body">
          <h3>{t.name}</h3>
          <p>{t.kind === "verified" ? "Verified collection" : t.kind === "drop" ? "Souk drop" : "Not checked by Souk"}</p>
        </div>
      </div>
    </Link>
  );
}
