"use client";
// Search and filter over the listings the server already rendered into data. No extra requests.
import { useMemo, useState } from "react";
import { SearchIcon } from "./Icons";
import { ListingTile, type Tile } from "./ListingTile";

export function MarketGrid({ tiles, initial = "all" }: { tiles: Tile[]; initial?: string }) {
  const [q, setQ] = useState("");
  const [f, setF] = useState(initial);
  const collections = useMemo(() => {
    const seen = new Map<string, string>();
    for (const t of tiles) if (t.kind !== "unchecked") seen.set(t.collection, t.collectionName);
    return [...seen.entries()];
  }, [tiles]);
  const cheap = BigInt(5e16); // 0.05 BNB

  const shown = tiles.filter((t) => {
    if (f === "open" && t.reserved) return false;
    if (f === "cheap" && BigInt(t.priceWei) >= cheap) return false;
    if (f.startsWith("0x") && t.collection !== f) return false;
    if (!q) return true;
    return `${t.name} ${t.collectionName} ${t.seller}`.toLowerCase().includes(q);
  });

  const pills: [string, string][] = [["all", "All"], ...collections, ["cheap", "Under 0.05 BNB"], ["open", "Open to anyone"]];

  return (
    <>
      <div className="tools">
        <label className="search">
          <SearchIcon />
          <input type="search" placeholder="Search NFTs or .ai sellers" aria-label="Search NFTs, collections or .ai sellers" value={q} onChange={(e) => setQ(e.target.value.trim().toLowerCase())} />
        </label>
        <div className="pills" role="group" aria-label="Filter">
          {pills.map(([k, label]) => (
            <button key={k} type="button" className="pill" aria-pressed={f === k} onClick={() => setF(k)}>
              {label}
            </button>
          ))}
        </div>
      </div>
      <p className="count" aria-live="polite">
        {shown.length} of {tiles.length} listed
      </p>
      {shown.length ? (
        <div className="grid">
          {shown.map((t) => (
            <ListingTile key={t.key} t={t} />
          ))}
        </div>
      ) : (
        <div className="empty">
          <p>No listings match.</p>
          <button
            type="button"
            className="btn btn--out"
            onClick={() => {
              setQ("");
              setF("all");
            }}
          >
            Clear filters
          </button>
        </div>
      )}
    </>
  );
}
