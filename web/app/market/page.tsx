import Link from "next/link";
import type { Address } from "viem";
import { CollectionCard } from "@/components/CollectionCard";
import { toTile } from "@/components/ListingCard";
import { MarketGrid } from "@/components/MarketGrid";
import { EscrowNote } from "@/components/RiskNote";
import { collectionSummaries, trusted } from "@/lib/collections";
import { listings } from "@/lib/data";

export const dynamic = "force-dynamic";
export const metadata = { title: "Souk market" };

/** Collections first; every listing below, filterable by collection and sortable by price. */
export default async function MarketPage({ searchParams }: { searchParams: Promise<{ c?: string }> }) {
  const [summaries, all] = await Promise.all([collectionSummaries(), listings()]);
  const onMarket = (await trusted(all)).sort((a, b) => (a.price < b.price ? -1 : a.price > b.price ? 1 : 0));
  const tiles = await Promise.all(onMarket.map(toTile));
  const c = (await searchParams).c?.toLowerCase();
  const initial = c && tiles.some((t) => t.collection === (c as Address)) ? c : "all";

  return (
    <>
      <section className="wrap page-h">
        <div className="row">
          <div>
            <h1>Market</h1>
            <p className="sub">Any NFT on BNB Chain, listed by asking your agent.</p>
          </div>
          <Link className="btn btn-a" href="/sell">
            List an NFT
          </Link>
        </div>
      </section>

      <section className="wrap" style={{ paddingBottom: "clamp(48px,6vw,80px)" }} aria-labelledby="cols">
        <div className="sec-h">
          <h2 id="cols">Collections</h2>
          <span className="micro">{summaries.length} on Souk</span>
        </div>
        <div className="grid">
          {summaries.map((s) => (
            <CollectionCard key={s.address} c={s} />
          ))}
        </div>
      </section>

      <section className="bone sec" aria-labelledby="all">
        <div className="wrap">
          {tiles.length ? (
            <MarketGrid tiles={tiles} initial={initial} />
          ) : (
            <>
              <div className="sec-h">
                <h2 id="all">Every listing</h2>
              </div>
              <div className="empty">
                <div>
                  <h3>Nothing listed yet</h3>
                  <p>Be the first: any NFT on BNB Chain can be listed by asking your agent.</p>
                </div>
                <Link className="btn btn-o" href="/sell">
                  List an NFT
                </Link>
              </div>
            </>
          )}
          <div style={{ marginTop: 18 }}>
            <EscrowNote />
          </div>
        </div>
      </section>
    </>
  );
}

