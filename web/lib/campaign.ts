// The Souk Chests campaign, computed from chain data only. The SoukChests contract enforces the rules; this module
// mirrors them so the site can show each person what they can claim right now, and who holds raffle entries.
//
// Claims: buy, sell and gift on Souk, one chest each per person. A sale must be at least MIN_SALE, the other side a
// different person and not the team, and only records from the start count. A pair of people backs only one market
// record: both sides of one sale can claim from it, but no other sale or gift between them counts.
// Holders: chests held now, by rarity (a listed chest counts for its seller). Team wallets are left out. A future raffle
// would weight them Common 1, Rare 3, Legendary 10 (entries).
import { CHEST_TIERS, type Tier } from "./chestTiers";

export const MIN_SALE = 1_000_000_000_000_000n; // 0.001 BNB
export const ENTRIES: Record<Tier, number> = { Common: 1, Rare: 3, Legendary: 10 };
export const PUBLIC_CHESTS = 299;
export const CLAIM_CHESTS = 190;
export const TASKS = ["buy", "sell", "gift"] as const;
export type Task = (typeof TASKS)[number];
export const TASK_ID: Record<Task, number> = { buy: 0, sell: 1, gift: 2 };

type Addr = string;
export type CSale = { seller: Addr; buyer: Addr; price: bigint; time: bigint };
export type CGift = { from: Addr; to: Addr; time: bigint };
/** A Claimed event: who, which task (0 buy, 1 sell, 2 gift) and the market record index. */
export type CClaim = { who: Addr; task: number; record: bigint };

export type TaskState = { claimed: boolean; claimable: number | null };
export type Person = {
  address: Addr;
  tasks: Record<Task, TaskState>;
  claimed: number;
  chests: number;
  tiers: Record<Tier, number>;
  entries: number;
};

export type CampaignInput = {
  start: bigint;
  market: Addr;
  team: Set<Addr>;
  sales: CSale[]; // market sales in index order
  gifts: CGift[]; // market gifts in index order
  claims: CClaim[]; // in the order they happened
  /** owner and art file of chest #1..#n (index 0 is #1); a listed chest is owned by the market */
  tokens: { owner: Addr; art: number }[];
  /** seller of each listed chest, by token number */
  listedBy: Map<number, Addr>;
};

export type Campaign = {
  people: Person[]; // by Legendary, then Rare, then chests held, then claims
  claimsLeft: number;
  totalEntries: number;
};

const lc = (a: string) => a.toLowerCase();
const pairKey = (a: Addr, b: Addr) => (a < b ? `${a}|${b}` : `${b}|${a}`);
const recordKey = (task: number, index: number) => (task === TASK_ID.gift ? `g${index}` : `s${index}`);

export const tierOfArt = (art: number): Tier | null =>
  ({ C: "Common", R: "Rare", L: "Legendary" } as const)[CHEST_TIERS[art - 1] as "C" | "R" | "L"] ?? null;

export function computeCampaign(i: CampaignInput): Campaign {
  const team = new Set([...i.team].map(lc));
  const market = lc(i.market);
  const people = new Map<Addr, Person>();
  const person = (a: Addr) => {
    const k = lc(a);
    let p = people.get(k);
    if (!p) {
      const t = () => ({ claimed: false, claimable: null });
      people.set(k, (p = { address: k, tasks: { buy: t(), sell: t(), gift: t() }, claimed: 0, chests: 0, tiers: { Common: 0, Rare: 0, Legendary: 0 }, entries: 0 }));
    }
    return p;
  };

  // what has been claimed, and which record each pair is tied to (the first claim between them)
  const tied = new Map<string, string>();
  for (const c of i.claims) {
    const idx = Number(c.record);
    const other =
      c.task === TASK_ID.gift ? i.gifts[idx]?.to : c.task === TASK_ID.buy ? i.sales[idx]?.seller : i.sales[idx]?.buyer;
    const p = person(c.who);
    const task = TASKS[c.task];
    if (task && !p.tasks[task].claimed) {
      p.tasks[task].claimed = true;
      p.claimed++;
    }
    if (other) {
      const k = pairKey(lc(c.who), lc(other));
      if (!tied.has(k)) tied.set(k, recordKey(c.task, idx));
    }
  }

  // candidates for each unclaimed task, oldest record first; the first one the contract would accept is "claimable"
  const offer = (who: Addr, other: Addr, task: Task, index: number, time: bigint) => {
    const me = lc(who), them = lc(other);
    if (time < i.start || me === them || team.has(me) || team.has(them)) return;
    const p = person(me);
    const s = p.tasks[task];
    if (s.claimed || s.claimable !== null) return;
    const t = tied.get(pairKey(me, them));
    if (t !== undefined && t !== recordKey(TASK_ID[task], index)) return;
    s.claimable = index;
  };
  i.sales.forEach((s, idx) => {
    if (s.price < MIN_SALE) return;
    offer(s.buyer, s.seller, "buy", idx, s.time);
    offer(s.seller, s.buyer, "sell", idx, s.time);
  });
  i.gifts.forEach((g, idx) => offer(g.from, g.to, "gift", idx, g.time));

  // raffle entries: chests held now (a listed chest counts for its seller)
  i.tokens.forEach((t, idx) => {
    const owner = lc(t.owner);
    const holder = owner === market ? lc(i.listedBy.get(idx + 1) ?? owner) : owner;
    const tier = tierOfArt(t.art);
    if (!tier || team.has(holder) || holder === market) return;
    const p = person(holder);
    p.chests++;
    p.tiers[tier]++;
    p.entries += ENTRIES[tier];
  });

  const list = [...people.values()].sort(
    (a, b) =>
      b.tiers.Legendary - a.tiers.Legendary || b.tiers.Rare - a.tiers.Rare || b.chests - a.chests || b.claimed - a.claimed || (a.address < b.address ? -1 : 1),
  );
  return {
    people: list,
    claimsLeft: Math.max(0, CLAIM_CHESTS - i.claims.length),
    totalEntries: list.reduce((n, p) => n + p.entries, 0),
  };
}

/**
 * For a raffle, if one is announced: the announced block's hash, mod the total entries, picks one entry from the list
 * in the order given. Anyone can redo it with the block hash and the entry list.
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
