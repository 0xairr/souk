// The Souk Chests campaign, computed from chain data only (no database), so anyone can recompute it.
//
// Tasks: buy, sell and gift on Souk, one chest each, once per person (at most 3). To keep it from being farmed:
//   - the other side must be a different person, and a pair of people counts only once across all tasks
//     (A selling to B, then B selling back or A gifting B, earns nothing more);
//   - a sale must be at least MIN_SALE;
//   - Souk's own wallets never count, and only activity from the campaign start counts.
// Reward chests are gifted by Souk's own wallet through the market; those gifts are the "delivered" count.
// Raffle: every chest held at the draw is entries by rarity (Common 1, Rare 3, Legendary 10). A listed chest counts
// for its seller. Souk's own wallets are left out.
import { tierOf, type Tier } from "./chestTiers";

export const MIN_SALE = 1_000_000_000_000_000n; // 0.001 BNB
export const ENTRIES: Record<Tier, number> = { Common: 1, Rare: 3, Legendary: 10 };
export const REWARD_CHESTS = 190;

type Addr = string;
export type CSale = { collection: Addr; tokenId: bigint; seller: Addr; buyer: Addr; price: bigint; time: bigint };
export type CGift = { collection: Addr; tokenId: bigint; from: Addr; to: Addr; time: bigint };

export type Person = {
  address: Addr;
  tasks: { buy: bigint | null; sell: bigint | null; gift: bigint | null }; // when each was completed (unix), or null
  earned: number;
  delivered: number;
  owed: number;
  chests: number;
  entries: number;
};

export type CampaignInput = {
  start: bigint;
  chests: Addr; // the Souk Chests drop
  market: Addr;
  own: Set<Addr>;
  sales: CSale[];
  gifts: CGift[];
  /** owner of chest #1..#n (index 0 is #1); a listed chest is owned by the market */
  owners: Addr[];
  /** seller of each listed chest, by token number */
  listedBy: Map<number, Addr>;
};

export type Campaign = {
  people: Person[]; // sorted by raffle entries, then earned
  rewardsDelivered: number;
  rewardsLeft: number;
  /** who is owed a reward chest now, first earned first, capped by what's left */
  queue: { address: Addr; count: number }[];
  totalEntries: number;
};

const lc = (a: string) => a.toLowerCase();
const pairKey = (a: Addr, b: Addr) => (a < b ? `${a}|${b}` : `${b}|${a}`);

export function computeCampaign(i: CampaignInput): Campaign {
  const own = new Set([...i.own].map(lc));
  const chests = lc(i.chests);
  const people = new Map<Addr, Person>();
  const person = (a: Addr) => {
    const k = lc(a);
    let p = people.get(k);
    if (!p) people.set(k, (p = { address: k, tasks: { buy: null, sell: null, gift: null }, earned: 0, delivered: 0, owed: 0, chests: 0, entries: 0 }));
    return p;
  };
  const usedPairs = new Set<string>();

  // events in time order, so "first" means first
  type Ev = { t: bigint; kind: "sale"; s: CSale } | { t: bigint; kind: "gift"; g: CGift };
  const events: Ev[] = [
    ...i.sales.map((s) => ({ t: s.time, kind: "sale" as const, s })),
    ...i.gifts.map((g) => ({ t: g.time, kind: "gift" as const, g })),
  ].sort((a, b) => (a.t < b.t ? -1 : a.t > b.t ? 1 : 0));

  for (const e of events) {
    if (e.t < i.start) continue;
    if (e.kind === "gift") {
      const from = lc(e.g.from), to = lc(e.g.to);
      if (own.has(from) && !own.has(to) && lc(e.g.collection) === chests) {
        person(to).delivered++; // a reward chest handed out by Souk
        continue;
      }
      if (from === to || own.has(from) || own.has(to)) continue;
      const k = pairKey(from, to);
      if (usedPairs.has(k)) continue;
      const p = person(from);
      if (p.tasks.gift !== null) continue; // the gift task already done; this pair stays unused
      usedPairs.add(k);
      p.tasks.gift = e.t;
    } else {
      const seller = lc(e.s.seller), buyer = lc(e.s.buyer);
      if (seller === buyer || own.has(seller) || own.has(buyer) || e.s.price < MIN_SALE) continue;
      const k = pairKey(seller, buyer);
      if (usedPairs.has(k)) continue;
      const s = person(seller), b = person(buyer);
      if (s.tasks.sell !== null && b.tasks.buy !== null) continue; // earns neither side anything
      usedPairs.add(k);
      if (s.tasks.sell === null) s.tasks.sell = e.t;
      if (b.tasks.buy === null) b.tasks.buy = e.t;
    }
  }

  // raffle entries: chests held now (a listed chest counts for its seller)
  i.owners.forEach((owner, idx) => {
    const id = idx + 1;
    const holder = lc(owner) === lc(i.market) ? lc(i.listedBy.get(id) ?? owner) : lc(owner);
    const tier = tierOf(id);
    if (!tier || own.has(holder) || holder === lc(i.market)) return;
    const p = person(holder);
    p.chests++;
    p.entries += ENTRIES[tier];
  });

  let delivered = 0;
  for (const p of people.values()) {
    p.earned = [p.tasks.buy, p.tasks.sell, p.tasks.gift].filter((t) => t !== null).length;
    p.owed = Math.max(0, p.earned - p.delivered);
    delivered += p.delivered;
  }
  const rewardsLeft = Math.max(0, REWARD_CHESTS - delivered);

  // first earned, first served: one queue slot per owed chest, ordered by when its task was done
  const slots: { address: Addr; t: bigint }[] = [];
  for (const p of people.values()) {
    const times = [p.tasks.buy, p.tasks.sell, p.tasks.gift].filter((t): t is bigint => t !== null).sort((a, b) => (a < b ? -1 : 1));
    for (const t of times.slice(p.delivered)) slots.push({ address: p.address, t });
  }
  slots.sort((a, b) => (a.t < b.t ? -1 : a.t > b.t ? 1 : a.address < b.address ? -1 : 1));
  const queue = new Map<Addr, number>();
  for (const s of slots.slice(0, rewardsLeft)) queue.set(s.address, (queue.get(s.address) ?? 0) + 1);

  const list = [...people.values()].sort((a, b) => b.entries - a.entries || b.earned - a.earned || (a.address < b.address ? -1 : 1));
  return {
    people: list,
    rewardsDelivered: delivered,
    rewardsLeft,
    queue: [...queue].map(([address, count]) => ({ address, count })),
    totalEntries: list.reduce((n, p) => n + p.entries, 0),
  };
}

/**
 * The raffle winner: a number from the announced block's hash picks one entry, weighted by entries. Anyone can redo
 * it with the published block hash and the entry list (people in the order computeCampaign returns).
 */
export function drawWinner(people: { address: Addr; entries: number }[], blockHash: string): Addr | null {
  const total = people.reduce((n, p) => n + p.entries, 0);
  if (!total) return null;
  let pick = BigInt(blockHash) % BigInt(total);
  for (const p of people) {
    if (pick < BigInt(p.entries)) return p.address;
    pick -= BigInt(p.entries);
  }
  return null;
}
