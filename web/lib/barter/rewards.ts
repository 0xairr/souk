// Pair-cap scoring for stats and reward chests, shared by Souk Barter fills and SoukMarketV2 trades.
// Rule: a trade counts toward rewards only if both sides are distinct Agent IDs (each has a handle, the handles
// differ, the wallets differ, neither is one of Souk's own wallets), and at most once per unordered wallet pair in
// any 24-hour window. The window is rolling from the last trade of that pair that counted.
import type { BarterEvents } from "./indexer";

export const PAIR_WINDOW_SECONDS = 86_400;

export type PairTrade = {
  /** Stable id, e.g. "barter:12" or "market:0xtx…:3". */
  id: string;
  a: string;
  b: string;
  aHandle: string | null;
  bHandle: string | null;
  /** Unix seconds. */
  time: number;
  source: "barter" | "market";
};

export type SkipReason = "OWN_WALLET" | "SAME_WALLET" | "MISSING_AGENT_ID" | "SAME_AGENT_ID" | "PAIR_CAP";

export type PairCapResult = {
  counted: PairTrade[];
  skipped: { trade: PairTrade; reason: SkipReason }[];
};

export const pairKey = (a: string, b: string) => {
  const x = a.toLowerCase();
  const y = b.toLowerCase();
  return x < y ? `${x}|${y}` : `${y}|${x}`;
};

/** Applies the rule to trades from any source; order of input doesn't matter (sorted by time, then id). */
export function applyPairCap(
  trades: PairTrade[],
  opts: { own?: Set<string>; windowSeconds?: number } = {},
): PairCapResult {
  const own = new Set([...(opts.own ?? [])].map((a) => a.toLowerCase()));
  const window = opts.windowSeconds ?? PAIR_WINDOW_SECONDS;
  const sorted = [...trades].sort((x, y) => x.time - y.time || (x.id < y.id ? -1 : x.id > y.id ? 1 : 0));
  const lastCounted = new Map<string, number>();
  const out: PairCapResult = { counted: [], skipped: [] };
  for (const t of sorted) {
    const a = t.a.toLowerCase();
    const b = t.b.toLowerCase();
    let reason: SkipReason | null = null;
    if (own.has(a) || own.has(b)) reason = "OWN_WALLET";
    else if (a === b) reason = "SAME_WALLET";
    else if (!t.aHandle || !t.bHandle) reason = "MISSING_AGENT_ID";
    else if (t.aHandle === t.bHandle) reason = "SAME_AGENT_ID";
    else {
      const k = pairKey(a, b);
      const last = lastCounted.get(k);
      if (last !== undefined && t.time - last < window) reason = "PAIR_CAP";
      else lastCounted.set(k, t.time);
    }
    if (reason) out.skipped.push({ trade: t, reason });
    else out.counted.push(t);
  }
  return out;
}

/** Barter fills as pair trades (maker vs filler, handles from the state read). */
export function barterPairTrades(ev: BarterEvents): PairTrade[] {
  const makerHandle = new Map(ev.created.map((c) => [c.id, c.makerHandle]));
  return ev.filled.map((f) => ({
    id: `barter:${f.id}`,
    a: f.maker,
    b: f.filler,
    aHandle: makerHandle.get(f.id) || null,
    bHandle: f.fillerHandle || null,
    time: Number(f.at),
    source: "barter" as const,
  }));
}

/**
 * SoukMarketV2 (or SoukMarket) sales as pair trades, so the market uses the same rule. Pass the sale's seller, buyer
 * and time, and a handle lookup (registry handleOf, already fetched).
 */
export function marketPairTrades(
  sales: { seller: string; buyer: string; time: bigint | number; id?: string }[],
  handleOf: (addr: string) => string | null | undefined,
): PairTrade[] {
  return sales.map((s, i) => ({
    id: s.id ?? `market:${i}`,
    a: s.seller,
    b: s.buyer,
    aHandle: handleOf(s.seller.toLowerCase()) || null,
    bHandle: handleOf(s.buyer.toLowerCase()) || null,
    time: Number(s.time),
    source: "market" as const,
  }));
}

// ------------------------------------------------------------------ stats

export type BarterStats = {
  /** Offers created by anyone who isn't one of Souk's own wallets. */
  offers: number;
  /** Fills where neither side is one of Souk's own wallets. */
  fills: number;
  /** Fills that pass the pair cap (what rewards count). */
  rewardFills: number;
  /** Distinct Agent ID holders who made an offer, filled one, or posted "open to offers" (own wallets left out). */
  uniqueAgentIds: number;
  /** Their addresses, so the site-wide "Agent IDs active" figure can take a union without double counting. */
  activeAddresses: string[];
};

export const BARTER_STAT_NOTES = {
  offers: "Swap offers made on Souk Barter, not counting Souk's own wallets.",
  fills: "Swaps that went through, not counting any with Souk's own wallets.",
  rewardFills: "Swaps that count for rewards: two different Agent IDs, at most once per pair of wallets per 24 hours.",
  uniqueAgentIds: "Agent ID holders who made, filled or asked for a swap offer. Each counts once.",
} as const;

/**
 * `trusted`, when given, keeps only offers whose every NFT is in a collection Souk vouches for (and posts about one),
 * the same rule the market figures use, so a self-deployed collection can't inflate the numbers.
 */
export function computeBarterStats(ev: BarterEvents, own: Set<string> = new Set(), trusted?: Set<string>): BarterStats {
  const o = new Set([...own].map((a) => a.toLowerCase()));
  const person = (a: string) => !o.has(a.toLowerCase());
  const ok = (c: string) => !trusted || trusted.has(c.toLowerCase());
  const counted = new Set(ev.created.filter((c) => [...c.offer.give, ...c.offer.want].every((a) => ok(a.collection))).map((c) => c.id));
  ev = { ...ev, created: ev.created.filter((c) => counted.has(c.id)), filled: ev.filled.filter((f) => counted.has(f.id)), signals: ev.signals.filter((s) => ok(s.collection)) };
  const active = new Set<string>();
  let offers = 0;
  for (const c of ev.created) {
    if (!person(c.offer.maker)) continue;
    offers++;
    active.add(c.offer.maker);
  }
  let fills = 0;
  for (const f of ev.filled) {
    if (person(f.filler)) active.add(f.filler);
    if (person(f.maker) && person(f.filler)) fills++;
  }
  for (const s of ev.signals) if (person(s.maker)) active.add(s.maker);
  const rewardFills = applyPairCap(barterPairTrades(ev), { own: o }).counted.length;
  return { offers, fills, rewardFills, uniqueAgentIds: active.size, activeAddresses: [...active].sort() };
}
