// Rebuilds Souk Barter's offer book from contract state: offerCount + offerAt(id) for every offer, nonceOf for every
// maker, signalCount + signalAt(i) for every "open to offers" post, and handleOf for every party. No event logs are
// read: public BSC RPCs keep only ~12 h of them and answer older ranges with an empty list, which would silently drop
// older offers from the book. The server keeps the last read in memory for a few seconds.
import { type Abi, type Address, type PublicClient } from "viem";
import { soukBarterAbi } from "./abi";
import { normaliseOffer, offerTypes, type BarterOffer, type OfferType } from "./core";

/** "stale": not closed on-chain, but the maker's side can no longer fill (checkMaker() != Ok); see staleReason. */
export type OfferStatus = "open" | "stale" | "filled" | "cancelled" | "expired" | "revoked";

export type IndexedOffer = {
  id: bigint;
  offer: BarterOffer;
  makerHandle: string;
  /** The named taker's .ai name, for offers only one wallet may take. */
  takerHandle?: string;
  types: OfferType[];
  /** Unix seconds. */
  createdAt: bigint;
  status: OfferStatus;
  /** Set once filled. */
  filler?: Address;
  fillerHandle?: string;
  fillIds?: bigint[];
  /** Unix seconds the offer was filled or closed on-chain. */
  settledAt?: bigint;
  /** Set by markStale(): the checkMaker() reason slug (maker-no-longer-owns, approval-missing, wbnb-balance, ...). */
  staleReason?: string;
};

export type Signal = {
  maker: Address;
  makerHandle: string;
  collection: Address;
  tokenId: bigint;
  open: boolean;
  note: string;
  /** Unix seconds of the latest post for this token. */
  at: bigint;
  /** Position in the contract's signal list (tie-breaker). */
  index: number;
};

export type BarterEvents = {
  created: { id: bigint; offer: BarterOffer; makerHandle: string; takerHandle?: string; at: bigint }[];
  filled: { id: bigint; filler: Address; maker: Address; fillIds: bigint[]; fillerHandle: string; at: bigint }[];
  /** kind: 0 cancelled, 1 expired, 2 revoked (SoukBarter.CloseKind). */
  closed: { id: bigint; maker: Address; kind: number; at: bigint }[];
  /** Each maker's current nonce (only makers who ever revoked, i.e. nonce > 0). */
  revoked: { maker: Address; nonce: bigint }[];
  signals: Signal[];
};

export const emptyEvents = (): BarterEvents => ({ created: [], filled: [], closed: [], revoked: [], signals: [] });

const lc = (a: string) => a.toLowerCase() as Address;

const registryAbi = [
  { type: "function", name: "handleOf", stateMutability: "view", inputs: [{ type: "address" }], outputs: [{ type: "string" }] },
] as const satisfies Abi;

type Call = { address: Address; abi: Abi; functionName: string; args?: readonly unknown[] };

/**
 * Reads are capped to the newest offers and posts. Anyone with an Agent ID can create offers or posts, so without a
 * cap a spammer could make every page load read thousands of entries. Older entries drop out of the book view only.
 */
export const MAX_OFFERS = 500;
export const MAX_SIGNALS = 300;

/** Many reads at once: one multicall where the chain has Multicall3, else parallel eth_calls. Any failure throws. */
async function readMany(client: PublicClient, calls: Call[]): Promise<unknown[]> {
  if (!calls.length) return [];
  if (client.chain?.contracts?.multicall3) {
    const out: unknown[] = [];
    for (let i = 0; i < calls.length; i += 200) {
      out.push(...((await client.multicall({ contracts: calls.slice(i, i + 200) as never, allowFailure: false })) as unknown[]));
    }
    return out;
  }
  return Promise.all(calls.map((c) => client.readContract(c as never)));
}

/**
 * Reads the whole book (newest MAX_OFFERS) and every signal from SoukBarter's state into `BarterEvents`. With `only`,
 * reads just that offer and no signals: plans that act on one offer use this, so the cap never hides it.
 */
export async function readState(client: PublicClient, barter: Address, registry: Address, only?: bigint): Promise<BarterEvents> {
  const ev = emptyEvents();
  const [count, sigCount] = (await readMany(client, [
    { address: barter, abi: soukBarterAbi, functionName: "offerCount" },
    { address: barter, abi: soukBarterAbi, functionName: "signalCount" },
  ])) as [bigint, bigint];
  const first = count > BigInt(MAX_OFFERS) ? count - BigInt(MAX_OFFERS) + 1n : 1n;
  const ids =
    only !== undefined
      ? only >= 1n && only <= count
        ? [only]
        : []
      : Array.from({ length: Number(count - first + 1n) }, (_, i) => first + BigInt(i));
  const sigFirst = only !== undefined ? Number(sigCount) : sigCount > BigInt(MAX_SIGNALS) ? Number(sigCount) - MAX_SIGNALS : 0;
  const offers = (await readMany(
    client,
    ids.map((id) => ({ address: barter, abi: soukBarterAbi, functionName: "offerAt", args: [id] })),
  )) as readonly [
    { status: number },
    Parameters<typeof normaliseOffer>[0],
    bigint,
    { filler: Address; at: bigint; kind: number },
    readonly bigint[],
  ][];
  const sigs = (await readMany(
    client,
    Array.from({ length: Number(sigCount) - sigFirst }, (_, i) => ({ address: barter, abi: soukBarterAbi, functionName: "signalAt", args: [BigInt(sigFirst + i)] })),
  )) as readonly [{ maker: Address; collection: Address; tokenId: bigint }, { open: boolean; at: bigint; note: string }][];

  const makers = [...new Set(offers.map(([, o]) => lc(o.maker)))];
  const people = [
    ...new Set([...makers, ...offers.map(([, o]) => lc(o.taker)), ...offers.map(([, , , s]) => lc(s.filler)), ...sigs.map(([k]) => lc(k.maker))]),
  ].filter(
    (a) => !/^0x0{40}$/.test(a),
  );
  const [handles, nonces] = await Promise.all([
    readMany(client, people.map((a) => ({ address: registry, abi: registryAbi, functionName: "handleOf", args: [a] }))),
    readMany(client, makers.map((a) => ({ address: barter, abi: soukBarterAbi, functionName: "nonceOf", args: [a] }))),
  ]);
  const handle = new Map(people.map((a, i) => [a, String(handles[i])]));

  offers.forEach(([record, body, createdAt, settled, fillIds], i) => {
    const id = ids[i];
    const offer = normaliseOffer(body);
    ev.created.push({ id, offer, makerHandle: handle.get(offer.maker) ?? "", takerHandle: handle.get(offer.taker) || undefined, at: BigInt(createdAt) });
    if (Number(record.status) === 2) {
      const filler = lc(settled.filler);
      ev.filled.push({ id, filler, maker: offer.maker, fillIds: [...fillIds], fillerHandle: handle.get(filler) ?? "", at: BigInt(settled.at) });
    } else if (Number(record.status) === 3) {
      ev.closed.push({ id, maker: offer.maker, kind: Number(settled.kind), at: BigInt(settled.at) });
    }
  });
  makers.forEach((m, i) => {
    const n = BigInt(nonces[i] as bigint);
    if (n > 0n) ev.revoked.push({ maker: m, nonce: n });
  });
  sigs.forEach(([k, st], i) => {
    const index = sigFirst + i;
    const maker = lc(k.maker);
    ev.signals.push({
      maker,
      makerHandle: handle.get(maker) ?? "",
      collection: lc(k.collection),
      tokenId: k.tokenId,
      open: st.open,
      note: st.note,
      at: BigInt(st.at),
      index,
    });
  });
  return ev;
}

/**
 * The offer book as of `now` (unix seconds). A Created offer is open until a Filled or Closed event, unless the
 * maker's nonce has moved past it (revoked) or its expiry has passed (expired), even before anyone reclaims it.
 */
export function buildBook(ev: BarterEvents, now: bigint): IndexedOffer[] {
  const nonce = new Map<string, bigint>();
  for (const r of ev.revoked) if ((nonce.get(r.maker) ?? 0n) < r.nonce) nonce.set(r.maker, r.nonce);
  const filled = new Map(ev.filled.map((f) => [f.id, f]));
  const closed = new Map(ev.closed.map((c) => [c.id, c]));
  return ev.created
    .map((c): IndexedOffer => {
      const base: IndexedOffer = {
        id: c.id,
        offer: c.offer,
        makerHandle: c.makerHandle,
        takerHandle: c.takerHandle,
        types: offerTypes(c.offer),
        createdAt: c.at,
        status: "open",
      };
      const f = filled.get(c.id);
      if (f) return { ...base, status: "filled", filler: f.filler, fillerHandle: f.fillerHandle, fillIds: f.fillIds, settledAt: f.at };
      const x = closed.get(c.id);
      if (x) return { ...base, status: x.kind === 0 ? "cancelled" : x.kind === 1 ? "expired" : "revoked", settledAt: x.at };
      if ((nonce.get(c.offer.maker) ?? 0n) > c.offer.nonce) return { ...base, status: "revoked" };
      if (now > c.offer.expiry) return { ...base, status: "expired" };
      return base;
    })
    .sort((a, b) => (a.id < b.id ? 1 : -1)); // newest first
}

/**
 * Marks open offers whose maker side can no longer fill as "stale", using one checkMaker(id, offer) result per open
 * offer (the caller batches them, e.g. with multicall). Arbitrary ERC-721s and WBNB emit Transfer/Approval logs on
 * their own contracts, which a per-offer log watch would have to scan for every collection; evaluating at read time
 * is one eth_call per open offer, so that is what the read API does.
 */
export function markStale(book: IndexedOffer[], makerReasons: Map<bigint, number>, slugOf: (code: number) => string): IndexedOffer[] {
  return book.map((o) => {
    if (o.status !== "open") return o;
    const r = makerReasons.get(o.id);
    if (r === undefined || r === 0) return o;
    return { ...o, status: "stale", staleReason: slugOf(r) };
  });
}

/** The current "open to offers" signals: the latest signal per (maker, collection, tokenId) that is still open. */
export function currentSignals(ev: BarterEvents): Signal[] {
  const latest = new Map<string, Signal>();
  const order = (s: Signal) => s.at * 1_000_000n + BigInt(s.index);
  for (const s of ev.signals) {
    const k = `${s.maker}:${s.collection}:${s.tokenId}`;
    const prev = latest.get(k);
    if (!prev || order(s) > order(prev)) latest.set(k, s);
  }
  return [...latest.values()].filter((s) => s.open).sort((a, b) => (order(a) < order(b) ? 1 : -1));
}

/** Open offers that a signal's owner could answer: targeted at them, or wanting that exact token or its collection. */
export function offersForToken(book: IndexedOffer[], owner: Address, collection: Address, tokenId: bigint): IndexedOffer[] {
  return book.filter(
    (o) =>
      o.status === "open" &&
      (/^0x0{40}$/.test(o.offer.taker) || o.offer.taker === owner) &&
      o.offer.maker !== owner &&
      o.offer.want.some((w) => w.collection === collection && (w.isAny || w.tokenId === tokenId)),
  );
}

export type BookFilter = { status?: OfferStatus | "all"; type?: OfferType; collection?: Address; wallet?: Address };

export function filterBook(book: IndexedOffer[], f: BookFilter): IndexedOffer[] {
  return book.filter((o) => {
    if ((f.status ?? "open") !== "all" && o.status !== (f.status ?? "open")) return false;
    if (f.type && !o.types.includes(f.type)) return false;
    if (f.collection && ![...o.offer.give, ...o.offer.want].some((a) => a.collection === f.collection)) return false;
    if (f.wallet && o.offer.maker !== f.wallet && o.offer.taker !== f.wallet && o.filler !== f.wallet) return false;
    return true;
  });
}

// ------------------------------------------------------------------ short cache (one per server instance)

type Cache = { key: string; events: BarterEvents; at: number; pending?: Promise<BarterEvents> };
let cache: Cache | undefined;

/** The current state, re-read at most once per `ttlMs`; concurrent callers share one read. A failed read throws. */
export async function barterState(client: PublicClient, barter: Address, registry: Address, ttlMs = 15_000): Promise<BarterEvents> {
  const key = `${barter}:${registry}`;
  if (!cache || cache.key !== key) cache = { key, events: emptyEvents(), at: 0 };
  const c = cache;
  if (c.at && Date.now() - c.at < ttlMs) return c.events;
  if (!c.pending) {
    c.pending = readState(client, barter, registry)
      .then((ev) => {
        c.events = ev;
        c.at = Date.now();
        return ev;
      })
      .finally(() => {
        c.pending = undefined;
      });
  }
  return c.pending;
}

/** Test hook: forget the cached read. */
export function resetBarterCache() {
  cache = undefined;
}
