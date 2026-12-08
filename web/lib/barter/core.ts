// Souk Barter: pure types and helpers shared by the plan API, the read API, the pages and the tests.
// Nothing here touches the chain.
import { formatEther, isAddress, keccak256, encodeAbiParameters, type Address, type Hex } from "viem";
import { soukBarterAbi } from "./abi";

export const MAX_ITEMS = 8;
export const MAX_DAYS = 90;
export const MAX_NOTE_BYTES = 280;

export type BarterAsset = { collection: Address; tokenId: bigint; isAny: boolean };
export type BarterOffer = {
  maker: Address;
  taker: Address;
  expiry: bigint;
  nonce: bigint;
  giveValue: bigint;
  wantValue: bigint;
  give: BarterAsset[];
  want: BarterAsset[];
};

/**
 * check() / checkMaker() reason codes, in contract order (SoukBarter.Reason). 0 means fill() would succeed.
 * `slug` is the short, stable form the read API returns for invalid offers.
 */
export const REASONS = [
  { code: 0, name: "Ok", slug: "ok", text: "The swap can be filled now." },
  { code: 1, name: "NotOpen", slug: "not-open", text: "This offer is no longer open (filled, cancelled, reclaimed, or unknown)." },
  { code: 2, name: "WrongOffer", slug: "wrong-offer", text: "The offer details don't match what was created. Reload the offer." },
  { code: 3, name: "Expired", slug: "expired", text: "This offer has expired." },
  { code: 4, name: "Revoked", slug: "revoked", text: "The maker revoked all their offers after making this one." },
  { code: 5, name: "TakerNotAllowed", slug: "taker-not-allowed", text: "This wallet can't fill this offer: it is the maker, or the offer is for a different wallet." },
  { code: 6, name: "TakerNoAgentId", slug: "taker-no-agent-id", text: "This wallet doesn't hold an Agent ID. Souk Barter is only for Agent ID holders." },
  { code: 7, name: "MakerNoAgentId", slug: "maker-no-agent-id", text: "The maker no longer holds an Agent ID." },
  { code: 8, name: "BadFillIds", slug: "bad-fill-ids", text: "The token numbers given don't match the offer (wrong count, or an exact item was changed)." },
  { code: 9, name: "DuplicateFillToken", slug: "duplicate-token", text: "The same token was given twice, or a given token is one the maker is offering." },
  { code: 10, name: "TakerMissingToken", slug: "taker-no-longer-owns", text: "This wallet doesn't own one of the NFTs the offer asks for." },
  { code: 11, name: "TakerNotApproved", slug: "taker-approval-missing", text: "One of your NFTs isn't approved for Souk Barter yet (approve that exact token)." },
  { code: 12, name: "MakerMissingToken", slug: "maker-no-longer-owns", text: "The maker no longer owns one of the NFTs they offered." },
  { code: 13, name: "MakerNotApproved", slug: "approval-missing", text: "One of the maker's NFTs isn't approved for Souk Barter (approval cleared, moved, or given to another market)." },
  { code: 14, name: "MakerWbnbBalance", slug: "wbnb-balance", text: "The maker no longer has enough WBNB for the top-up they offered." },
  { code: 15, name: "MakerWbnbAllowance", slug: "wbnb-allowance", text: "The maker's WBNB allowance to Souk Barter is below the top-up they offered." },
  { code: 16, name: "TakerWbnbBalance", slug: "taker-wbnb-balance", text: "This wallet doesn't have enough WBNB for the top-up the offer asks for (wrap BNB first)." },
  { code: 17, name: "TakerWbnbAllowance", slug: "taker-wbnb-allowance", text: "This wallet's WBNB allowance to Souk Barter is below the top-up the offer asks for." },
] as const;
export type ReasonName = (typeof REASONS)[number]["name"];

export const BARTER_RISK =
  "NFT prices can go to zero. Souk doesn't vet unverified collections, promises no returns, and can't undo a swap. Check every collection address and token number before you say yes.";
export const APPROVE_NOTE =
  "Each approval lets Souk Barter move that one NFT, and only inside a swap that matches an open offer. Approving never moves it by itself, and Souk never asks for approval of a whole collection.";
export const WBNB_TOPUP_NOTE =
  "Top-ups are paid in WBNB (wrapped BNB, 1:1). Nothing is deposited: the WBNB stays in your wallet and Souk Barter pulls it from your allowance only inside the swap. If you spend, unwrap or un-approve it, the offer simply can't fill. Souk Barter never holds NFTs, WBNB or BNB.";
export const ONE_APPROVAL_NOTE =
  "An NFT holds one approval at a time: approving it for Souk Barter, Souk Bids or the Souk market replaces the others, so approve just before you act.";
export const UNVERIFIED_NOTE = "One or more collections here are not verified by Souk; check the addresses.";

// ------------------------------------------------------------------ classification

export type OfferType = "exact" | "targeted" | "collection";

/** An offer can be several types at once: targeted (taker set) and collection (any wildcard) combine. */
export function offerTypes(o: Pick<BarterOffer, "taker" | "want">): OfferType[] {
  const t: OfferType[] = [];
  const targeted = !/^0x0{40}$/i.test(o.taker);
  const wildcard = o.want.some((w) => w.isAny);
  if (!wildcard) t.push("exact");
  if (wildcard) t.push("collection");
  if (targeted) t.push("targeted");
  return t;
}

export function hashOffer(o: BarterOffer): Hex {
  const offerParam = soukBarterAbi.find((x) => x.type === "function" && x.name === "hashOffer")!.inputs;
  return keccak256(encodeAbiParameters(offerParam, [o]));
}

// ------------------------------------------------------------------ parsing

export class BarterInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "BarterInputError";
  }
}

/**
 * Parses "0xColl:123,0xColl:*" into assets. "*" (or "any") means any token of that collection, allowed only on the
 * want side. Duplicates of an exact item are refused here so the agent gets a clear message before the chain does.
 */
export function parseAssets(raw: string | null | undefined, side: "give" | "want"): BarterAsset[] {
  const v = (raw ?? "").trim();
  if (!v) throw new BarterInputError(`${side} is required, like 0xCollection:123${side === "want" ? " or 0xCollection:*" : ""}`);
  const parts = v.split(",").map((p) => p.trim()).filter(Boolean);
  if (parts.length < 1 || parts.length > MAX_ITEMS) throw new BarterInputError(`${side} must list 1 to ${MAX_ITEMS} NFTs`);
  const out: BarterAsset[] = [];
  const seen = new Set<string>();
  for (const p of parts) {
    const m = p.match(/^(0x[0-9a-fA-F]{40})[:#](\*|any|\d{1,78})$/);
    if (!m || !isAddress(m[1], { strict: false })) throw new BarterInputError(`${side} item "${p}" must look like 0xCollection:123`);
    const collection = m[1].toLowerCase() as Address;
    const isAny = m[2] === "*" || m[2] === "any";
    if (isAny && side === "give") throw new BarterInputError("give items must be exact tokens you own, not \"any\"");
    const tokenId = isAny ? 0n : BigInt(m[2]);
    if (!isAny) {
      const k = `${collection}:${tokenId}`;
      if (seen.has(k)) throw new BarterInputError(`${side} lists ${k} twice`);
      seen.add(k);
    }
    out.push({ collection, tokenId, isAny });
  }
  return out;
}

export function parseIds(raw: string | null | undefined): bigint[] | null {
  const v = (raw ?? "").trim();
  if (!v) return null;
  const parts = v.split(",").map((p) => p.trim());
  if (parts.length > MAX_ITEMS || parts.some((p) => !/^\d{1,78}$/.test(p))) {
    throw new BarterInputError("fill must be a comma-separated list of token numbers, one per wanted item");
  }
  return parts.map((p) => BigInt(p));
}

/** Third-party text (notes, collection names) made safe to show: no control characters, trimmed, capped. */
export function cleanText(s: string, max = 120): string {
  const t = s.replace(/[\x00-\x1f\x7f]+/g, " ").replace(/\s+/g, " ").trim();
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
}

// ------------------------------------------------------------------ wording

export const bnbText = (wei: bigint) => `${formatEther(wei)} BNB`;
export const wbnbText = (wei: bigint) => `${formatEther(wei)} WBNB`;

export function assetText(a: BarterAsset, name?: (c: Address) => string): string {
  const subject = name ? name(a.collection) : `the NFT collection at ${a.collection}`;
  return a.isAny ? `any one NFT from ${subject}` : `${subject} #${a.tokenId}`;
}

export function bundleText(assets: BarterAsset[], value: bigint, name?: (c: Address) => string): string {
  const items = assets.map((a) => assetText(a, name));
  if (value > 0n) items.push(`${wbnbText(value)}`);
  return items.join(" + ");
}

/** JSON-safe view of an offer (bigints as decimal strings), the shape the APIs return and accept-swap rebuilds from. */
export function offerJson(o: BarterOffer) {
  return {
    maker: o.maker,
    taker: o.taker,
    expiry: o.expiry.toString(),
    nonce: o.nonce.toString(),
    giveValue: o.giveValue.toString(),
    wantValue: o.wantValue.toString(),
    give: o.give.map((a) => ({ collection: a.collection, tokenId: a.tokenId.toString(), isAny: a.isAny })),
    want: o.want.map((a) => ({ collection: a.collection, tokenId: a.tokenId.toString(), isAny: a.isAny })),
  };
}

export function normaliseOffer(o: {
  maker: string;
  taker: string;
  expiry: bigint | number;
  nonce: bigint | number;
  giveValue: bigint;
  wantValue: bigint;
  give: readonly { collection: string; tokenId: bigint; isAny: boolean }[];
  want: readonly { collection: string; tokenId: bigint; isAny: boolean }[];
}): BarterOffer {
  const lc = (a: string) => a.toLowerCase() as Address;
  return {
    maker: lc(o.maker),
    taker: lc(o.taker),
    expiry: BigInt(o.expiry),
    nonce: BigInt(o.nonce),
    giveValue: o.giveValue,
    wantValue: o.wantValue,
    give: o.give.map((a) => ({ collection: lc(a.collection), tokenId: a.tokenId, isAny: a.isAny })),
    want: o.want.map((a) => ({ collection: lc(a.collection), tokenId: a.tokenId, isAny: a.isAny })),
  };
}
