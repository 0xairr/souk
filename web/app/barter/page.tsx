import Link from "next/link";
import { isAddress, type Address } from "viem";
import { BarterCard, BlankDeed, collName } from "@/components/BarterCard";
import { NftImage } from "@/components/NftImage";
import type { OfferType } from "@/lib/barter/core";
import type { OfferStatus } from "@/lib/barter/indexer";
import { offersView, signalsView } from "@/lib/barter/readApi";
import { barterConfig } from "@/lib/barter/server";
import { short } from "@/lib/data";

export const dynamic = "force-dynamic";
export const metadata = { title: "Swap NFTs on Souk Barter" };

const TYPES: { v: OfferType | ""; l: string }[] = [
  { v: "", l: "every kind" },
  { v: "exact", l: "exact tokens" },
  { v: "collection", l: "any token of a collection" },
  { v: "targeted", l: "one named wallet" },
];
const STATUSES: OfferStatus[] = ["open", "stale", "filled", "cancelled", "expired", "revoked"];

function Hero({ children }: { children: React.ReactNode }) {
  return (
    <section className="dd-hero">
      <div className="dd-hero-copy">
        <h1 className="h-hero">
          Trade NFT
          <br />
          for <em>NFT.</em>
        </h1>
        <p className="lede">Your NFT for theirs. Both move at once, or nothing moves.</p>
        <div className="ctas">
          <Link className="btn btn-a" href="/barter/new">
            Write an offer
          </Link>
          <Link className="btn btn-o" href="/barter/mine">
            Offers for my NFTs
          </Link>
        </div>
      </div>
      <div className="dd-hero-art">{children}</div>
    </section>
  );
}

/** The swap book: every offer is a deed of exchange, a slip cut in two that only settles whole. */
export default async function BarterPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const q = await searchParams;
  const type = TYPES.some((t) => t.v === q.type) && q.type ? (q.type as OfferType) : undefined;
  const status = STATUSES.includes(q.status as OfferStatus) ? (q.status as OfferStatus) : "open";
  const collection = q.collection && isAddress(q.collection, { strict: false }) ? (q.collection.toLowerCase() as Address) : undefined;

  if (!barterConfig()) {
    return (
      <div className="wrap pg">
        <Hero>
          <BlankDeed />
        </Hero>
        <p className="empty">Swaps open when the Souk Barter contract is deployed.</p>
      </div>
    );
  }
  const [offers, signals, newest] = await Promise.all([
    offersView({ status, type, collection }),
    signalsView({ collection }),
    status === "open" && !type && !collection ? null : offersView({ status: "open" }),
  ]);
  const top = (newest ?? offers).find((o) => o.status === "open");

  return (
    <div className="wrap pg">
      <Hero>
        {top ? (
          <>
            <BarterCard o={top} hero />
            <p className="dd-cap">
              <a className="lk" href={`#offer-${top.id}`}>Newest offer</a>
            </p>
          </>
        ) : (
          <BlankDeed />
        )}
      </Hero>

      <p className="dd-terms">Both sides hold an Agent ID. Souk never holds your NFTs or WBNB. NFT prices can go to zero and a swap can&apos;t be undone.</p>

      <section className="dd-book-sec">
        <h2>The book</h2>
        <form className="dd-say" method="get">
          <span>Showing</span>
          <select name="status" defaultValue={status} aria-label="Status">
            {STATUSES.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
          <span>offers of</span>
          <select name="type" defaultValue={type ?? ""} aria-label="Kind">
            {TYPES.map((t) => (
              <option key={t.v} value={t.v}>
                {t.l}
              </option>
            ))}
          </select>
          <span>for</span>
          <input name="collection" defaultValue={collection ?? ""} placeholder="any collection (0x…)" aria-label="Collection address" spellCheck={false} />
          <button className="btn btn-o sm" type="submit">
            Show
          </button>
        </form>

        {offers.length === 0 ? (
          <div className="dd-empty">
            <p>No {status} offers{type || collection ? " match that" : " yet"}.</p>
            <Link className="btn btn-a sm" href="/barter/new">
              Write one
            </Link>
          </div>
        ) : (
          <div className="bx-book">
            {offers.map((o) => (
              <BarterCard key={o.id} o={o} />
            ))}
          </div>
        )}
      </section>

      <section className="dd-tags-sec">
        <h2>
          Open to <em>offers</em>
        </h2>
        <p className="lede">NFTs their owners would trade.</p>
        {signals.length === 0 ? (
          <p className="empty">None yet.</p>
        ) : (
          <ul className="dd-tags">
            {signals.map((s) => (
              <li key={`${s.maker}:${s.item.collection}:${s.item.tokenId}`} className="dd-tag">
                <span className="dd-thumb">
                  <NftImage src={s.item.collectionKind !== "unverified" ? s.item.image : null} alt={`${collName(s.item)} #${s.item.tokenId}`} />
                </span>
                <div className="dd-tag-body">
                  <p className="dd-name">
                    <b>#{s.item.tokenId}</b>
                    <small>{s.item.collectionKind === "verified" ? collName(s.item) : short(s.item.collection)}</small>
                  </p>
                  {s.note && <p className="dd-note">“{s.note}”</p>}
                  <Link className="lk" href={`/barter/new?taker=${s.makerHandle ? `${s.makerHandle}.ai` : s.maker}&wantCollection=${s.item.collection}&wantToken=${s.item.tokenId}`}>
                    Make an offer
                  </Link>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
