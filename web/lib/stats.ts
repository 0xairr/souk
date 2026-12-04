// Honest public numbers (project rule): only real on-chain activity, only in collections Souk can vouch for
// (verified hackathon collections and Souk drops), people counted once by address/Agent ID, and our own wallets
// (SOUK_OWN_WALLETS) left out of every figure.
import type { Listing, Offer, Sale } from "./chain";

export type StatsInput = {
  sales: Sale[];
  listings: Listing[];
  offers: Offer[];
  dropMinters: Map<string, string[]>; // drop address -> minter handles
  handleToAddress: Map<string, string>;
  trusted: Set<string>;
  own: Set<string>;
  /** wallets that minted or claimed a Souk Chest */
  chestMinters?: string[];
};

export type Stats = {
  agentIdsActive: number; // distinct people who traded, listed, offered or minted
  traders: number; // distinct people on either side of a counted sale
  minters: number; // distinct people who minted a Souk drop or a Souk Chest
  trades: number; // sales between two people who aren't our own wallets
  volumeWei: bigint; // total price of those trades
  liveListings: number;
  drops: number;
};

export const STAT_NOTES = {
  agentIdsActive: "Agent ID holders who bought, sold, listed, made an offer or minted. Each person counts once; Souk's own wallets are left out.",
  trades: "Sales in verified collections and Souk drops, not counting any with Souk's own wallets. Every sale counts, whatever its price.",
  volume: "The total price of those sales.",
  minters: "Agent ID holders who minted from a Souk drop or minted or claimed a Souk Chest.",
} as const;

export function computeStats(i: StatsInput): Stats {
  const lc = (a: string) => a.toLowerCase();
  const own = new Set([...i.own].map(lc));
  const person = (a: string) => !own.has(lc(a));
  const active = new Set<string>();
  const traders = new Set<string>();

  let trades = 0;
  let volumeWei = 0n;
  for (const s of i.sales) {
    if (!i.trusted.has(lc(s.collection))) continue;
    for (const a of [s.seller, s.buyer]) {
      if (person(a)) {
        traders.add(lc(a));
        active.add(lc(a));
      }
    }
    if (person(s.seller) && person(s.buyer)) {
      trades++;
      volumeWei += s.price;
    }
  }

  const liveListings = i.listings.filter((l) => i.trusted.has(lc(l.collection)));
  for (const l of liveListings) if (person(l.seller)) active.add(lc(l.seller));
  for (const o of i.offers) if (i.trusted.has(lc(o.collection)) && person(o.maker)) active.add(lc(o.maker));

  const minterKeys = new Set<string>();
  for (const handles of i.dropMinters.values()) {
    for (const h of handles) {
      const addr = i.handleToAddress.get(h);
      if (addr && !person(addr)) continue;
      const key = addr ? lc(addr) : `handle:${h}`;
      minterKeys.add(key);
      active.add(key);
    }
  }
  for (const a of i.chestMinters ?? []) {
    if (!person(a)) continue;
    minterKeys.add(lc(a));
    active.add(lc(a));
  }

  return {
    agentIdsActive: active.size,
    traders: traders.size,
    minters: minterKeys.size,
    trades,
    volumeWei,
    liveListings: liveListings.length,
    drops: [...i.dropMinters.values()].filter((h) => h.length > 0).length, // drops someone has minted from
  };
}
