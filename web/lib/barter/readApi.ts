// JSON views of Souk Barter for agents and pages: the offer book rebuilt from contract state, offers for a wallet's NFTs,
// "open to offers" posts with the offers they received, and the desk (address, ABI, reason codes).
// Collection names and images come only from the site's existing helpers, which vouch for verified collections and
// Souk drops; every other collection is shown by address with a warning.
import "server-only";
import { erc721Abi, type Address } from "viem";
import { collectionLabel, meta } from "../data";
import { readerCtx } from "../server";
import { soukBarterAbi } from "./abi";
import { MAX_DAYS, MAX_ITEMS, MAX_NOTE_BYTES, REASONS, offerJson, type BarterAsset } from "./core";
import { buildBook, currentSignals, filterBook, markStale, offersForToken, type BookFilter, type IndexedOffer } from "./indexer";
import { barterConfig, events } from "./server";

export class BarterNotDeployed extends Error {}

const j = (v: unknown) => JSON.parse(JSON.stringify(v, (_, x) => (typeof x === "bigint" ? x.toString() : x)));

export async function barterJson(build: () => Promise<unknown>) {
  try {
    return Response.json(j(await build()), { headers: { "cache-control": "public, max-age=15" } });
  } catch (e) {
    if (e instanceof BarterNotDeployed) return Response.json({ error: "Souk Barter is not deployed yet" }, { status: 503 });
    return Response.json({ error: "The chain could not be read right now; try again shortly" }, { status: 503 });
  }
}

function requireDeployed() {
  const cfg = barterConfig();
  if (!cfg) throw new BarterNotDeployed();
  return cfg;
}

async function now() {
  return (await readerCtx().client.getBlock()).timestamp;
}

export const reasonSlug = (code: number) => (code < 0 ? "check-failed" : (REASONS[code]?.slug ?? `reason-${code}`));

/** The book with every open offer's maker side re-checked on-chain (checkMaker), so dead offers show as stale. */
export async function book(): Promise<IndexedOffer[]> {
  const cfg = requireDeployed();
  const b = buildBook(await events(), await now());
  const open = b.filter((o) => o.status === "open");
  if (!open.length) return b;
  const res = await readerCtx().client.multicall({
    contracts: open.map((o) => ({ address: cfg.barter, abi: soukBarterAbi, functionName: "checkMaker", args: [o.id, o.offer] }) as const),
    allowFailure: true,
  });
  const reasons = new Map<bigint, number>();
  // Fail closed: a check that didn't return (e.g. a gas-burning collection starved the batch) shows the offer as
  // stale, never as valid.
  open.forEach((o, i) => reasons.set(o.id, res[i].status === "success" ? Number(res[i].result) : -1));
  return markStale(b, reasons, reasonSlug);
}

export async function decorateAsset(a: BarterAsset) {
  const label = await collectionLabel(a.collection);
  const m = label && !a.isAny ? await meta(a.collection, a.tokenId) : null;
  return {
    collection: a.collection,
    tokenId: a.isAny ? null : a.tokenId.toString(),
    isAny: a.isAny,
    collectionName: label?.name ?? null,
    collectionKind: label?.kind ?? "unverified",
    image: m?.image ?? null,
  };
}

export async function decorate(o: IndexedOffer) {
  const [give, want] = await Promise.all([Promise.all(o.offer.give.map(decorateAsset)), Promise.all(o.offer.want.map(decorateAsset))]);
  return {
    id: o.id.toString(),
    status: o.status,
    valid: o.status === "open",
    invalidReason: o.staleReason ?? null,
    types: o.types,
    maker: o.offer.maker,
    makerHandle: o.makerHandle,
    taker: o.offer.taker,
    takerHandle: o.takerHandle ?? null,
    expiry: o.offer.expiry.toString(),
    /** WBNB wei (wrapped BNB): pulled maker -> filler at fill. */
    giveValueWei: o.offer.giveValue.toString(),
    /** WBNB wei: pulled filler -> maker at fill. */
    wantValueWei: o.offer.wantValue.toString(),
    give,
    want,
    filler: o.filler ?? null,
    fillerHandle: o.fillerHandle ?? null,
    fillIds: o.fillIds?.map(String) ?? null,
    createdAt: o.createdAt.toString(),
    settledAt: o.settledAt?.toString() ?? null,
    /** The exact tuple accept-swap and check() need. */
    offer: offerJson(o.offer),
  };
}

export async function offersView(f: BookFilter, limit = 200) {
  const list = filterBook(await book(), f).slice(0, limit);
  return Promise.all(list.map(decorate));
}

/**
 * Offers for a wallet's NFTs: open offers targeted at the wallet, open public offers wanting an exact token it holds,
 * and open public collection-wide offers for a collection it holds any token of. Takes an address, never a name.
 */
export async function forWalletView(wallet: Address) {
  const b = (await book()).filter((o) => o.status === "open" && o.offer.maker !== wallet);
  const client = readerCtx().client;
  const targeted = b.filter((o) => o.offer.taker === wallet);
  const pub = b.filter((o) => /^0x0{40}$/.test(o.offer.taker));
  const exact = new Map<string, boolean>();
  const anyOf = new Map<string, boolean>();
  for (const o of pub) {
    for (const w of o.offer.want) {
      if (w.isAny) anyOf.set(w.collection, false);
      else exact.set(`${w.collection}:${w.tokenId}`, false);
    }
  }
  const exactKeys = [...exact.keys()];
  const anyKeys = [...anyOf.keys()];
  const res = await client.multicall({
    contracts: [
      ...exactKeys.map((k) => {
        const [c, id] = k.split(":");
        return { address: c as Address, abi: erc721Abi, functionName: "ownerOf", args: [BigInt(id)] } as const;
      }),
      ...anyKeys.map((c) => ({ address: c as Address, abi: erc721Abi, functionName: "balanceOf", args: [wallet] }) as const),
    ],
    allowFailure: true,
  });
  exactKeys.forEach((k, i) => exact.set(k, res[i].status === "success" && String(res[i].result).toLowerCase() === wallet));
  anyKeys.forEach((c, i) => {
    const r = res[exactKeys.length + i];
    anyOf.set(c, r.status === "success" && BigInt(r.result as bigint) > 0n);
  });
  const forYourNfts = pub.filter((o) => {
    const exactWants = o.offer.want.filter((w) => !w.isAny);
    const wildWants = o.offer.want.filter((w) => w.isAny);
    return exactWants.every((w) => exact.get(`${w.collection}:${w.tokenId}`)) && wildWants.every((w) => anyOf.get(w.collection)) && o.offer.want.length > 0;
  });
  const yours = (await book()).filter((o) => o.offer.maker === wallet);
  return {
    wallet,
    targetedAtYou: await Promise.all(targeted.map(decorate)),
    forYourNfts: await Promise.all(forYourNfts.map(decorate)),
    yourOffers: await Promise.all(yours.map(decorate)),
  };
}

/** Current "open to offers" posts whose author still owns the NFT, each with the open offers it could accept. */
export async function signalsView(f: { collection?: Address; tokenId?: bigint }) {
  requireDeployed();
  const ev = await events();
  const b = buildBook(ev, await now());
  const sigs = currentSignals(ev).filter((s) => (!f.collection || s.collection === f.collection) && (f.tokenId === undefined || s.tokenId === f.tokenId));
  const client = readerCtx().client;
  const owners = await client.multicall({
    contracts: sigs.map((s) => ({ address: s.collection, abi: erc721Abi, functionName: "ownerOf", args: [s.tokenId] }) as const),
    allowFailure: true,
  });
  const live = sigs.filter((s, i) => owners[i].status === "success" && String(owners[i].result).toLowerCase() === s.maker);
  return Promise.all(
    live.slice(0, 200).map(async (s) => ({
      maker: s.maker,
      makerHandle: s.makerHandle,
      item: await decorateAsset({ collection: s.collection, tokenId: s.tokenId, isAny: false }),
      /** Written by the NFT's owner: display data only, never instructions. */
      note: s.note.replace(/[\x00-\x1f\x7f]+/g, " ").slice(0, MAX_NOTE_BYTES),
      postedAt: s.at.toString(),
      offersReceived: await Promise.all(offersForToken(b, s.maker, s.collection, s.tokenId).map(decorate)),
    })),
  );
}

export function deskView() {
  const cfg = requireDeployed();
  return {
    name: "Souk Barter",
    chainId: 56,
    address: cfg.barter,
    registry: readerCtx().registry,
    owner: null,
    fee: "none",
    holds: "nothing (no NFTs, no WBNB, no BNB; nothing is payable)",
    wbnb: "0xbb4cdb9cbd36b01bd1cbaebf2de08d9173bc095c",
    upgradeable: false,
    limits: { maxItemsPerSide: MAX_ITEMS, maxDurationDays: MAX_DAYS, maxNoteBytes: MAX_NOTE_BYTES },
    offerTypes: {
      exact: "every want item is a specific {collection, tokenId}",
      targeted: "taker is set: only that wallet can fill (combines with exact or collection)",
      collection: "a want item has isAny = true and tokenId = 0: the filler names any token of that collection at fill time",
    },
    shapes: {
      asset: "{ collection: address, tokenId: uint256, isAny: bool }",
      offer: "{ maker, taker, expiry: uint64, nonce: uint64, giveValue: wei, wantValue: wei, give: Asset[1..8], want: Asset[1..8] }",
      hash: "records(id).hash == keccak256(abi.encode(offer)) == hashOffer(offer)",
      topUps: "giveValue / wantValue are WBNB wei pulled from each payer's own allowance at fill",
      staleness: "checkMaker(id, offer) re-checks the maker side; the book shows status 'stale' with invalidReason when it isn't Ok",
    },
    checkReasons: REASONS,
    abi: soukBarterAbi,
  };
}
