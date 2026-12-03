"use client";
// Every listing, narrowed to one collection and sorted by price. Works on data the server already rendered.
import { useMemo, useState } from "react";
import { ListingTile, type Tile } from "./ListingTile";

export function MarketGrid({ tiles, initial = "all" }: { tiles: Tile[]; initial?: string }) {
  const [col, setCol] = useState(initial);
  const [sort, setSort] = useState<"lo" | "hi">("lo");
  const collections = useMemo(() => {
    const seen = new Map<string, string>();
    for (const t of tiles) seen.set(t.collection, t.collectionName);
    return [...seen.entries()];
  }, [tiles]);

  const shown = tiles
    .filter((t) => col === "all" || t.collection === col)
    .sort((a, b) => {
      const d = BigInt(a.priceWei) - BigInt(b.priceWei);
      return (d < 0n ? -1 : d > 0n ? 1 : 0) * (sort === "lo" ? 1 : -1);
    });

  return (
    <>
      <div className="sec-h">
        <h2 id="all">
          Every listing <span className="micro">· {shown.length}</span>
        </h2>
        <div className="row">
          <label className="field">
            <span>Collection</span>
            <select className="inp" value={col} onChange={(e) => setCol(e.target.value)}>
              <option value="all">All collections</option>
              {collections.map(([a, n]) => (
                <option key={a} value={a}>
                  {n}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>Sort</span>
            <select className="inp" value={sort} onChange={(e) => setSort(e.target.value as "lo" | "hi")}>
              <option value="lo">Price, low to high</option>
              <option value="hi">Price, high to low</option>
            </select>
          </label>
        </div>
      </div>
      <div className="grid">
        {shown.map((t) => (
          <ListingTile key={t.key} t={t} />
        ))}
      </div>
    </>
  );
}
