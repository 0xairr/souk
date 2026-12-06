// Read-only access to Souk's contracts. Every function reads chain state directly (paged views + multicall);
// there is no database. Pages wrap these in a 30 s cache; the functions themselves stay uncached and testable.
import { BaseError, HttpRequestError, parseAbiItem, RpcRequestError, TimeoutError, zeroAddress, type Address, type Hex, type PublicClient } from "viem";
import { agentIdRegistryAbi, erc721Abi, soukChestsAbi, soukDropAbi, soukLaunchpadAbi, soukMarketAbi, soukMarketV2Abi } from "./abi";
import { soukDropV1Abi } from "./abiV1";
import { chestCandidates, chestMinterSet, dropMintList } from "./minters";
import { launchpads, readDropInfo, rememberVersion, type Version } from "./drops";

export type ReaderCtx = {
  client: PublicClient;
  market: Address;
  /** SoukMarketV2 (signed orders). Unset means every listing stays on the escrow market. */
  marketV2?: Address;
  launchpad: Address;
  /** retired launchpads; their drops are still read and counted */
  launchpadV1?: Address;
  launchpadV2?: Address;
  /** block the current launchpad was deployed in: where v3 mint events start */
  launchpadBlock?: bigint;
  registry: Address;
  verified: { address: Address; name: string; cover?: string }[];
  hiddenDrops: Set<string>;
  /** the SoukChests contract, a trusted collection like Souk drops */
  chests?: Address;
};

export type Listing = { collection: Address; tokenId: bigint; seller: Address; reservedFor: Hex; price: bigint };
export type Offer = {
  id: bigint;
  maker: Address;
  expiry: bigint;
  anyToken: boolean;
  open: boolean;
  collection: Address;
  tokenId: bigint;
  amount: bigint;
  expired: boolean;
};
export type Sale = {
  collection: Address;
  tokenId: bigint;
  seller: Address;
  buyer: Address;
  price: bigint;
  time: bigint;
  viaOffer: boolean;
};
export type DropSummary = {
  address: Address;
  creator: Address;
  creatorHandle: string;
  name: string;
  symbol: string;
  description: string;
  image: string;
  imageExt: string;
  perTokenImage: boolean;
  maxSupply: number;
  perPerson: number;
  price: bigint;
  start: bigint;
  end: bigint;
  totalMinted: number;
  allowlistOnly: boolean;
  reserve: number;
  reserveMinted: number;
  revealable: boolean;
  revealed: boolean;
  /** which launchpad made it: 3 is current, 1 and 2 are retired */
  version: Version;
};

const PAGE = 200n;
const MINTED = parseAbiItem("event Minted(address indexed minter, uint256 firstId, uint256 qty)");
const CLAIMED = parseAbiItem("event Claimed(address indexed who, uint8 indexed task, uint256 recordIndex, uint256 tokenId)");
/** Claimed-event scan per chests contract, kept on a warm instance so only new blocks are read. */
const CHEST_MINTED = parseAbiItem("event Minted(address indexed to, uint256 indexed tokenId, uint256 art, uint8 kind)");
const claimLogs = new Map<string, { to: bigint; out: { who: Address; task: number; record: bigint }[]; minters: { to: Address; kind: number }[] }>();
const LOG_CHUNK = 5_000n; // public BSC RPCs cap eth_getLogs at 10k blocks
const LOG_PARALLEL = 8;

/** Runs `fetch` over [from, latest] in LOG_CHUNK block ranges, up to LOG_PARALLEL at a time; results in block order. */
async function scanChunks<T>(from: bigint, latest: bigint, fetch: (from: bigint, to: bigint) => Promise<T[]>): Promise<T[]> {
  const ranges: [bigint, bigint][] = [];
  for (let f = from; f <= latest; f += LOG_CHUNK) ranges.push([f, f + LOG_CHUNK - 1n > latest ? latest : f + LOG_CHUNK - 1n]);
  const out: T[][] = new Array(ranges.length);
  for (let i = 0; i < ranges.length; i += LOG_PARALLEL) {
    const batch = ranges.slice(i, i + LOG_PARALLEL);
    const res = await Promise.all(batch.map(([f, to]) => fetch(f, to)));
    res.forEach((r, j) => (out[i + j] = r));
  }
  return out.flat();
}
const LOG_FALLBACK = 200_000n; // ~2 days of blocks, if the launchpad's deploy block isn't configured
/** Minted-event scan per drop, kept across requests on a warm instance so only new blocks are read. */
const mintLogs = new Map<string, { to: bigint; out: Address[] }>();
const OWNER_SCAN_CAP = 5_000;
const MULTICALL_BATCH = 500;
const lc = (a: string) => a.toLowerCase() as Address;

/** Cheapest active listing price in a collection, or null if none. */
export function collectionFloor(listings: Listing[], collection: Address): bigint | null {
  const c = lc(collection);
  let floor: bigint | null = null;
  for (const l of listings) if (l.collection === c && (floor === null || l.price < floor)) floor = l.price;
  return floor;
}

/** True if an error came from the network or the RPC node, rather than from a contract reverting. */
function isTransportError(e: unknown): boolean {
  return (
    e instanceof BaseError &&
    !!e.walk((x) => x instanceof HttpRequestError || x instanceof TimeoutError || x instanceof RpcRequestError)
  );
}

/**
 * Multicall in batches of 500. A call that reverts becomes `undefined`; a network or RPC failure THROWS, because
 * treating "the node didn't answer" as "this doesn't exist" can be destructive (e.g. unpinning every drop's art).
 */
export async function multicallAll<T>(client: PublicClient, contracts: readonly unknown[]): Promise<(T | undefined)[]> {
  const out: (T | undefined)[] = [];
  for (let i = 0; i < contracts.length; i += MULTICALL_BATCH) {
    const res = await client.multicall({
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      contracts: contracts.slice(i, i + MULTICALL_BATCH) as any,
      allowFailure: true,
      batchSize: 0,
    });
    for (const r of res) {
      if (r.status === "success") out.push(r.result as T);
      else if (isTransportError(r.error)) throw r.error;
      else out.push(undefined);
    }
  }
  return out;
}

async function exists(client: PublicClient, collection: Address, id: number): Promise<boolean> {
  try {
    await client.readContract({ address: collection, abi: erc721Abi, functionName: "ownerOf", args: [BigInt(id)] });
    return true;
  } catch {
    return false;
  }
}

/**
 * Highest minted token id, for collections without totalSupply (7 of the 8 verified ones). Probes powers of
 * two in one multicall, then binary-searches. Assumes ids are minted in sequence (true for these collections);
 * a burned id exactly at a probe point can make it stop early.
 */
export async function highestId(client: PublicClient, collection: Address): Promise<number> {
  const probes = Array.from({ length: 13 }, (_, i) => 2 ** i); // 1 .. 4096
  const owners = await multicallAll<Address>(
    client,
    probes.map((id) => ({ address: collection, abi: erc721Abi, functionName: "ownerOf", args: [BigInt(id)] })),
  );
  const firstMissing = owners.findIndex((o) => o === undefined);
  if (firstMissing === 0) return 0; // no token 1: empty, or only token 0
  if (firstMissing === -1) return OWNER_SCAN_CAP;
  let lo = probes[firstMissing - 1];
  let hi = probes[firstMissing];
  while (hi - lo > 1) {
    const mid = Math.floor((lo + hi) / 2);
    if (await exists(client, collection, mid)) lo = mid;
    else hi = mid;
  }
  return lo;
}

/** Token ids in [first, last] (capped at 5,000 ids) that `wallet` owns in `collection`. */
export async function ownedIn(
  client: PublicClient,
  collection: Address,
  wallet: Address,
  first: number,
  last: number,
): Promise<bigint[]> {
  last = Math.min(last, first + OWNER_SCAN_CAP - 1);
  const ids = Array.from({ length: Math.max(0, last - first + 1) }, (_, i) => BigInt(first + i));
  const owners = await multicallAll<Address>(
    client,
    ids.map((id) => ({ address: collection, abi: erc721Abi, functionName: "ownerOf", args: [id] })),
  );
  return ids.filter((_, i) => owners[i] !== undefined && lc(owners[i]!) === lc(wallet));
}

export function souk(ctx: ReaderCtx) {
  const { client } = ctx;
  const market = { address: ctx.market, abi: soukMarketAbi } as const;
  const registry = { address: ctx.registry, abi: agentIdRegistryAbi } as const;

  const chunkedMulticall = <T,>(contracts: readonly unknown[]) => multicallAll<T>(client, contracts);

  async function getListings(): Promise<Listing[]> {
    const all: Listing[] = [];
    for (let offset = 0n; ; offset += PAGE) {
      const [page, total] = await client.readContract({ ...market, functionName: "activeListings", args: [offset, PAGE] });
      for (const l of page) {
        all.push({ collection: lc(l.collection), tokenId: l.tokenId, seller: lc(l.seller), reservedFor: l.reservedFor, price: l.price });
      }
      if (offset + PAGE >= total) return all;
    }
  }

  async function getOffers(): Promise<Offer[]> {
    const now = (await client.getBlock()).timestamp;
    const all: Offer[] = [];
    for (let offset = 0n; ; offset += PAGE) {
      const [ids, page, total] = await client.readContract({ ...market, functionName: "openOffers", args: [offset, PAGE] });
      page.forEach((o, i) =>
        all.push({ ...o, id: ids[i], maker: lc(o.maker), collection: lc(o.collection), expiry: BigInt(o.expiry), expired: BigInt(o.expiry) <= now }),
      );
      if (offset + PAGE >= total) return all;
    }
  }

  /** Completed trades, newest first. */
  async function getSales(limit?: number): Promise<Sale[]> {
    const count = await client.readContract({ ...market, functionName: "saleCount" });
    const want = limit === undefined ? count : BigInt(Math.min(limit, Number(count)));
    const out: Sale[] = [];
    for (let offset = count - want; offset < count; offset += PAGE) {
      const [page] = await client.readContract({ ...market, functionName: "sales", args: [offset, PAGE] });
      for (const s of page) out.push({ ...s, collection: lc(s.collection), seller: lc(s.seller), buyer: lc(s.buyer), time: BigInt(s.time) });
    }
    return out.slice(0, Number(want)).reverse();
  }

  /**
   * Every sale on SoukMarketV2, newest first, in the escrow market's shape. Deliberately separate from
   * getSales: the chest campaign reads getSales, and SoukChests only honours escrow-market sales, so
   * merging these in would show people "earning" chests the contract will refuse.
   */
  async function getSalesV2(): Promise<Sale[]> {
    if (!ctx.marketV2) return [];
    const m2 = { address: ctx.marketV2, abi: soukMarketV2Abi } as const;
    const count = await client.readContract({ ...m2, functionName: "saleCount" });
    const out: Sale[] = [];
    for (let offset = 0n; offset < count; offset += PAGE) {
      const [page] = await client.readContract({ ...m2, functionName: "sales", args: [offset, PAGE] });
      for (const s of page) {
        out.push({ ...s, collection: lc(s.collection), seller: lc(s.seller), buyer: lc(s.buyer), time: BigInt(s.time), viaOffer: false });
      }
    }
    return out.reverse();
  }

  /** Every NFT gifted to a .ai name through the market, oldest first. */
  async function getGifts(): Promise<{ collection: Address; tokenId: bigint; from: Address; to: Address; time: bigint }[]> {
    const count = await client.readContract({ ...market, functionName: "giftCount" });
    const out: { collection: Address; tokenId: bigint; from: Address; to: Address; time: bigint }[] = [];
    for (let offset = 0n; offset < count; offset += PAGE) {
      const [page] = await client.readContract({ ...market, functionName: "gifts", args: [offset, PAGE] });
      for (const g of page) out.push({ collection: lc(g.collection), tokenId: g.tokenId, from: lc(g.from), to: lc(g.to), time: BigInt(g.time) });
    }
    return out;
  }

  /** Owner of tokens 1..n of an ERC-721 (null where unreadable), in one batched multicall. */
  async function ownersOf(collection: Address, n: number): Promise<(Address | null)[]> {
    const res = await chunkedMulticall<Address>(Array.from({ length: n }, (_, i) => ({ address: collection, abi: erc721Abi, functionName: "ownerOf", args: [BigInt(i + 1)] })));
    return res.map((a) => (a ? lc(a) : null));
  }

  /** .ai name of each address (null if none), in one batched multicall. */
  async function handlesOf(addrs: Address[]): Promise<(string | null)[]> {
    const res = await chunkedMulticall<string>(addrs.map((a) => ({ ...registry, functionName: "handleOf", args: [a] })));
    return res.map((h) => (h ? h : null));
  }

  /** SoukChests state: counters, each chest's owner and art, and every claim so far (oldest first). */
  async function getChests(chests: Address, fromBlock: bigint | undefined) {
    const c = { address: chests, abi: soukChestsAbi } as const;
    const [total, publicCount, claimCount, teamMinted, soldOutBlock, start] = await client.readContract({ ...c, functionName: "status" });
    const n = Number(total);
    const [owners, arts] = await Promise.all([
      chunkedMulticall<Address>(Array.from({ length: n }, (_, i) => ({ ...c, functionName: "ownerOf", args: [BigInt(i + 1)] }))),
      chunkedMulticall<bigint>(Array.from({ length: n }, (_, i) => ({ ...c, functionName: "artOf", args: [BigInt(i + 1)] }))),
    ]);
    const latest = await client.getBlockNumber();
    const log = claimLogs.get(lc(chests)) ?? { to: (fromBlock ?? latest - LOG_FALLBACK) - 1n, out: [], minters: [] };
    const scannedTo = log.to;
    const logs = await scanChunks(log.to + 1n, latest, (f, to) => client.getLogs({ address: chests, events: [CLAIMED, CHEST_MINTED], fromBlock: f, toBlock: to }));
    if (log.to === scannedTo && latest > log.to) {
      // only one scan may extend the cache; a concurrent one that finished first already did
      for (const l of logs) {
        if (l.eventName === "Claimed") log.out.push({ who: lc(l.args.who!), task: Number(l.args.task), record: l.args.recordIndex! });
        else log.minters.push({ to: lc(l.args.to!), kind: Number(l.args.kind) });
      }
      log.to = latest;
    }
    claimLogs.set(lc(chests), log);
    // Public RPCs return only ~12-15 hours of logs, so `log.minters` alone misses almost everyone.
    // State decides: every holder (and anyone the logs still name) is checked against mintedPublic.
    const candidates = chestCandidates(owners.filter((o): o is Address => !!o), log.minters);
    const minted = await chunkedMulticall<boolean>(candidates.map((a) => ({ ...c, functionName: "mintedPublic", args: [a] })));
    const chestMinters = chestMinterSet(candidates, new Map(candidates.map((a, i) => [a, minted[i] === true])), log.minters);
    return {
      total: n,
      publicCount: Number(publicCount),
      claimCount: Number(claimCount),
      teamMinted,
      soldOutBlock,
      start,
      tokens: owners.map((o, i) => ({ owner: o ? lc(o) : zeroAddress, art: Number(arts[i] ?? 0n) })),
      claims: [...log.out],
      /** every mint the RPC still has logs for (0 free mint, 1 team, 2 claim). Not complete: see chestMinters */
      minters: [...log.minters],
      /** distinct people who minted a public chest or claimed one, from contract state */
      chestMinters,
    };
  }

  const versionOf = new Map<string, Version>();

  /** Drops from every launchpad, oldest launchpad first, each in creation order. */
  async function dropAddresses(): Promise<Address[]> {
    const all: Address[] = [];
    for (const lp of launchpads(ctx)) {
      for (let offset = 0n; ; offset += PAGE) {
        const [page, total] = await client.readContract({ address: lp.address, abi: soukLaunchpadAbi, functionName: "dropsPage", args: [offset, PAGE] });
        for (const a of page) {
          versionOf.set(lc(a), lp.version);
          rememberVersion(a, lp.version);
          all.push(lc(a));
        }
        if (offset + PAGE >= total) break;
      }
    }
    return all;
  }

  async function infoOf(drop: Address) {
    if (!versionOf.size) await dropAddresses();
    return readDropInfo(client, drop, versionOf.get(lc(drop)) ?? 3);
  }

  /** Every drop's info, hidden ones included. A drop whose info can't be read is an error, never "missing". */
  async function allDrops(): Promise<DropSummary[]> {
    const addrs = await dropAddresses();
    type V2Fields = "reserve" | "reserveMinted" | "revealable" | "revealed";
    const infos = await chunkedMulticall<Omit<DropSummary, "address" | V2Fields> & Partial<Pick<DropSummary, V2Fields>>>(
      addrs.map((address) => ({ address, abi: versionOf.get(address) === 1 ? soukDropV1Abi : soukDropAbi, functionName: "info" })),
    );
    return infos.map((info, i) => {
      if (!info) throw new Error(`could not read drop ${addrs[i]}`);
      const v2 = { reserve: 0, reserveMinted: 0, revealable: false, revealed: false, ...info };
      return { ...v2, address: addrs[i], creator: lc(info.creator), version: versionOf.get(addrs[i]) ?? 3 };
    });
  }

  /** All Souk drops except hidden ones, oldest first. */
  async function getDrops(): Promise<DropSummary[]> {
    return (await allDrops()).filter((d) => !ctx.hiddenDrops.has(d.address));
  }

  /** Images of every drop, hidden ones too: hiding a drop must not get its art unpinned. */
  async function getAllDropImages(): Promise<string[]> {
    return (await allDrops()).map((d) => d.image);
  }

  /** The `.ai` handles that minted each token of a drop, in token order. */
  async function getDropMinters(drop: Address): Promise<string[]> {
    if (!versionOf.size) await dropAddresses();
    if ((versionOf.get(lc(drop)) ?? 3) < 3) {
      const info = await infoOf(drop);
      const calls = Array.from({ length: info.totalMinted }, (_, i) => ({
        address: drop,
        abi: soukDropV1Abi, // v1 and v2 share minterHandleOf
        functionName: "minterHandleOf",
        args: [BigInt(i + 1)],
      }));
      return (await chunkedMulticall<string>(calls)).filter((h): h is string => !!h);
    }
    // v3 drops store no minter names, and logs only reach ~12-15 hours back on public RPCs. Count from
    // state instead: holders plus anyone the logs still name, each counted by the drop's own mintedBy.
    const info = await infoOf(drop);
    const holders = await chunkedMulticall<Address>(
      Array.from({ length: info.totalMinted }, (_, i) => ({ address: drop, abi: soukDropAbi, functionName: "ownerOf", args: [BigInt(i + 1)] })),
    );
    const candidates = chestCandidates(holders.filter((h): h is Address => !!h), (await v3Minters(drop)).map((to) => ({ to })));
    const counts = await chunkedMulticall<bigint>(candidates.map((a) => ({ address: drop, abi: soukDropAbi, functionName: "mintedBy", args: [a] })));
    const minters = dropMintList(candidates, new Map(candidates.map((a, i) => [a, counts[i] ?? 0n])));
    const unique = [...new Set(minters)];
    const handles = await chunkedMulticall<string>(unique.map((a) => ({ ...registry, functionName: "handleOf", args: [a] })));
    const name = new Map(unique.map((a, i) => [a, handles[i] ?? ""]));
    return minters.map((a) => name.get(a) ?? "").filter((h) => !!h);
  }

  /** v3 drops store no minter names: read who minted each token from Minted events, scanning only new blocks. */
  async function v3Minters(drop: Address): Promise<Address[]> {
    const latest = await client.getBlockNumber();
    const c = mintLogs.get(lc(drop)) ?? { to: (ctx.launchpadBlock ?? latest - LOG_FALLBACK) - 1n, out: [] as Address[] };
    const scannedTo = c.to;
    const logs = await scanChunks(c.to + 1n, latest, (f, to) => client.getLogs({ address: drop, event: MINTED, fromBlock: f, toBlock: to }));
    if (c.to === scannedTo && latest > c.to) {
      for (const l of logs) for (let i = 0n; i < (l.args.qty ?? 0n); i++) c.out.push(lc(l.args.minter!));
      c.to = latest;
    }
    mintLogs.set(lc(drop), c);
    return c.out;
  }

  /** Address of each .ai handle (null if none), in one multicall. */
  async function ownerOfHandles(handles: string[]): Promise<(Address | null)[]> {
    const res = await chunkedMulticall<Address>(
      handles.map((h) => ({ ...registry, functionName: "ownerOfHandle", args: [h] })),
    );
    return res.map((a) => (a && a !== zeroAddress ? lc(a) : null));
  }

  async function handleOf(who: Address): Promise<string | null> {
    const h = await client.readContract({ ...registry, functionName: "handleOf", args: [who] });
    return h ? h : null;
  }

  /** Verified collections plus visible Souk drops: the only collections shops and stats count. */
  async function trustedCollections(): Promise<Set<string>> {
    const drops = (await dropAddresses()).filter((a) => !ctx.hiddenDrops.has(a));
    return new Set([...ctx.verified.map((v) => v.address), ...drops, ...(ctx.chests ? [lc(ctx.chests)] : [])]);
  }

  /** A `.ai` shop: only that person's active listings in trusted collections. Never their holdings. */
  async function shopListings(handle: string): Promise<Listing[]> {
    const owner = await client.readContract({ ...registry, functionName: "ownerOfHandle", args: [handle] });
    if (owner === zeroAddress) return [];
    const trusted = await trustedCollections();
    return (await getListings()).filter((l) => l.seller === lc(owner) && trusted.has(l.collection));
  }

  /**
   * NFTs a wallet holds in trusted collections (address in, never a name). Scans ownerOf over each
   * collection's id range: Souk drops 1..totalMinted, others 0..highest minted id, capped at 5,000 ids.
   */
  async function holdings(wallet: Address, only?: Address[]): Promise<{ collection: Address; tokenId: bigint }[]> {
    const drops = new Set(await dropAddresses());
    const collections = (only ?? [...(await trustedCollections())]).map(lc);
    const out: { collection: Address; tokenId: bigint }[] = [];
    for (const collection of collections) {
      let first = 0;
      let last: number;
      if (drops.has(collection)) {
        first = 1;
        last = (await infoOf(collection)).totalMinted;
      } else {
        last = await highestId(client, collection);
      }
      for (const tokenId of await ownedIn(client, collection, wallet, first, last)) out.push({ collection, tokenId });
    }
    return out;
  }

  return { getChests, getGifts, getSalesV2, ownersOf, handlesOf, getListings, getOffers, getSales, getDrops, getAllDropImages, getDropMinters, handleOf, ownerOfHandles, shopListings, holdings, trustedCollections };
}

