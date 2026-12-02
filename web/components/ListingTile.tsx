import Link from "next/link";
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

export function ListingTile({ t }: { t: Tile }) {
  return (
    <Link className="card" href={t.href}>
      <div style={{ position: "relative" }}>
        <NftImage src={t.image} alt={t.name} />
        <span className="strip">
          <b>{t.price}</b>
          {t.reserved ? <span className="res">Reserved for one .ai name</span> : <span>{t.seller}</span>}
        </span>
      </div>
      <div className="card-body">
        <h3>{t.name}</h3>
        <p>
          {t.kind === "verified" ? "Verified collection" : t.kind === "drop" ? "Souk drop" : "Not checked by Souk"} · by {t.seller}
        </p>
      </div>
    </Link>
  );
}
