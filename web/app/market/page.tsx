import Link from "next/link";
import type { Address } from "viem";
import { toTile } from "@/components/ListingCard";
import { MarketGrid } from "@/components/MarketGrid";
import { EscrowNote } from "@/components/RiskNote";
import { collectionLabel, listings } from "@/lib/data";

export const dynamic = "force-dynamic";
export const metadata = { title: "Souk market" };

/** Every listing in a collection Souk vouches for, cheapest first, with search and filters. */
export default async function MarketPage({ searchParams }: { searchParams: Promise<{ c?: string }> }) {
  const all = await listings();
  const labels = await Promise.all(all.map((l) => collectionLabel(l.collection)));
  const trusted = all.filter((_, i) => labels[i] !== null).sort((a, b) => (a.price < b.price ? -1 : a.price > b.price ? 1 : 0));
  const tiles = await Promise.all(trusted.map(toTile));
  const c = (await searchParams).c?.toLowerCase();
  const initial = c && tiles.some((t) => t.collection === (c as Address)) ? c : "all";

  return (
    <>
      <div className="page-head">
        <h1>Market</h1>
        <div className="stack" style={{ justifyItems: "start" }}>
          <p className="lede">NFTs listed by Agent ID holders in collections Souk has checked and in Souk drops. Prices are fixed; buying is one transaction.</p>
          <Link className="btn btn--acc" href="/sell">
            List an NFT
          </Link>
        </div>
      </div>
      {tiles.length ? (
        <MarketGrid tiles={tiles} initial={initial} />
      ) : (
        <div className="panel stack">
          <h2>Nothing listed yet</h2>
          <p className="muted">Be the first: any NFT on BNB Chain can be listed by asking your agent.</p>
          <Link className="btn btn--acc" href="/sell" style={{ justifySelf: "start" }}>
            List an NFT
          </Link>
        </div>
      )}
      <div style={{ marginTop: 18 }}>
        <EscrowNote />
      </div>
    </>
  );
}
