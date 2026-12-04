// The off-chain order index. It holds signatures, nothing else, and it is never the authority:
// SoukMarketV2 decides whether an order fills. Everything read back out of it — from IPFS, or from
// an agent's POST — is untrusted input and is parsed strictly before it is used or shown.
import { isAddress, isHex, verifyTypedData, type Address, type Hex } from "viem";
import { jsonOrderFields, orderTypedData, type SignedOrderFields } from "./orders";

export type StoredOrder = { order: SignedOrderFields; signature: Hex };

/** JSON-safe form: bigints as decimal strings, since JSON has no integers that big. */
export function serializeStoredOrder(s: StoredOrder) {
  return { order: jsonOrderFields(s.order), signature: s.signature };
}

function bigintField(src: Record<string, unknown>, name: string): bigint {
  const raw = src[name];
  // 78 digits is the longest a uint256 can be. Checking length first matters: BigInt() on a
  // multi-megabyte digit string blocks the event loop for most of a second, before any auth.
  if (typeof raw !== "string" || raw.length > 78 || !/^\d+$/.test(raw)) {
    throw new Error(`${name} must be a whole number of at most 78 digits`);
  }
  return BigInt(raw);
}

/** Lowercased, because every lookup is: a checksummed pin would be invisible to the buy plan. */
function addressField(src: Record<string, unknown>, name: string): Address {
  const raw = src[name];
  if (typeof raw !== "string" || !isAddress(raw)) throw new Error(`${name} must be an address`);
  return raw.toLowerCase() as Address;
}

const SECP256K1_HALF_N = 0x7fffffffffffffffffffffffffffffff5d576e7357a4501ddfe92f46681b20a0n;

/**
 * The single form OpenZeppelin's ECDSA.recover accepts: v of 27 or 28 and s in the lower half of
 * the curve order. viem verifies the other three forms too, so without this anyone could take a
 * published signature, flip it into a twin the contract rejects, and post it as a duplicate listing
 * that reverts for every buyer. Checked at parse time so poisoned pins already stored are dropped too.
 */
function isCanonicalSignature(sig: Hex): boolean {
  const v = parseInt(sig.slice(130, 132), 16);
  const s = BigInt(`0x${sig.slice(66, 130)}`);
  return (v === 27 || v === 28) && s <= SECP256K1_HALF_N;
}

/** Parse untrusted JSON into an order, or throw naming the first bad field. */
export function parseStoredOrder(input: unknown): StoredOrder {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    throw new Error("expected an order object");
  }
  const { order, signature } = input as Record<string, unknown>;
  if (typeof order !== "object" || order === null || Array.isArray(order)) {
    throw new Error("expected an order object");
  }
  if (typeof signature !== "string" || !isHex(signature) || signature.length !== 132) {
    throw new Error("signature must be 65 bytes of hex");
  }
  if (!isCanonicalSignature(signature)) {
    throw new Error("signature must be canonical (v of 27 or 28, low s), the only form the contract accepts");
  }
  const o = order as Record<string, unknown>;
  const reservedFor = o.reservedFor;
  if (typeof reservedFor !== "string" || !isHex(reservedFor) || reservedFor.length !== 66) {
    throw new Error("reservedFor must be 32 bytes of hex");
  }
  return {
    order: {
      seller: addressField(o, "seller"),
      collection: addressField(o, "collection"),
      tokenId: bigintField(o, "tokenId"),
      price: bigintField(o, "price"),
      reservedFor,
      signedAt: bigintField(o, "signedAt"),
      expiry: bigintField(o, "expiry"),
      nonce: bigintField(o, "nonce"),
    },
    signature,
  };
}

/**
 * True only when `order.seller` really signed this order, for this market.
 * The index must check this before storing, or anyone could post listings in someone else's name.
 */
export function verifyOrderSignature(
  order: SignedOrderFields,
  signature: Hex,
  market: Address,
): Promise<boolean> {
  return verifyTypedData({
    ...orderTypedData(order, market),
    address: order.seller,
    signature,
  }).catch(() => false);
}

/** What the chain says about one order's token, as the contract itself would read it. */
export type OnChainState = {
  /** The market the order names, so the approval can be compared against it. */
  market: Address;
  owner: Address;
  /** Who the token is approved to, from `getApproved(tokenId)`. */
  approved: Address;
  approvedForAll: boolean;
  spentUpTo: bigint;
  now: bigint;
};

/**
 * Why this order cannot be filled right now, or null when it can. This is the read-side mirror of
 * `fillOrder`'s checks: the market feed shows only orders that pass, so a listing on Souk is one a
 * buyer can actually take rather than a promise that reverts.
 */
export function fillability(order: SignedOrderFields, state: OnChainState): string | null {
  if (state.owner.toLowerCase() !== order.seller.toLowerCase()) {
    return "the seller no longer owns this token";
  }
  if (!state.approvedForAll && state.approved.toLowerCase() !== state.market.toLowerCase()) {
    return "the seller has not approved Souk for this token";
  }
  if (order.nonce <= state.spentUpTo) return "replaced by a newer listing, or cancelled";
  if (state.now < order.signedAt) return "not fillable yet";
  if (state.now >= order.expiry) return "expired";
  return null;
}

/**
 * Tag the index pins carry. Deliberately NOT `souk`, which the uploads cleanup cron scans: that job
 * unpins anything tagged `souk` and older than 48 hours that no drop image references, so an order
 * stored under that tag would be deleted out from under the market two days after it was signed.
 */
export const ORDER_TAG = "soukOrder";

export type IndexedOrder = { id: string; stored: StoredOrder };

export type OrderQuery = {
  /** Stop reading pins at this many. The bound has to be on the fetch, not on the result. */
  limit: number;
  collection?: Address;
  tokenId?: bigint;
  seller?: Address;
};

export type OrderIndexLike = {
  put(stored: StoredOrder): Promise<void>;
  list(q: OrderQuery): Promise<IndexedOrder[]>;
  remove(ids: string[]): Promise<void>;
};

/**
 * Pins the chain has already retired for this token, and that this new order replaces.
 *
 * The test is `nonce <= spentUpTo`, not `nonce < incoming.nonce`. Signing a new order does NOT
 * invalidate an older one — only a cancel or a fill raises `spentUpTo`. Pruning on nonce order
 * alone would delete a pin for an order that is still perfectly fillable, so the feed would stop
 * showing a 1 BNB listing that anyone holding its signature could still take. Hiding a live
 * obligation is worse than keeping a stale-looking row: the row is the truth.
 */
export function supersededIds(
  existing: IndexedOrder[],
  incoming: SignedOrderFields,
  spentUpTo: bigint,
): string[] {
  return existing
    .filter(
      (e) =>
        e.stored.order.seller.toLowerCase() === incoming.seller.toLowerCase() &&
        e.stored.order.collection.toLowerCase() === incoming.collection.toLowerCase() &&
        e.stored.order.tokenId === incoming.tokenId &&
        e.stored.order.nonce < incoming.nonce &&
        e.stored.order.nonce <= spentUpTo,
    )
    .map((e) => e.id);
}

/** Pinata as the order index. Returns null when PINATA_JWT is unset, same as uploads. */
export function pinataOrderIndex(env: Record<string, string | undefined> = process.env): OrderIndexLike | null {
  if (!env.PINATA_JWT) return null;
  return {
    async put(stored) {
      const { PinataSDK } = await import("pinata");
      const sdk = new PinataSDK({ pinataJwt: env.PINATA_JWT, pinataGateway: env.PINATA_GATEWAY });
      await sdk.upload.public
        .json(serializeStoredOrder(stored))
        .keyvalues({
          [ORDER_TAG]: "1",
          collection: stored.order.collection,
          tokenId: stored.order.tokenId.toString(),
          seller: stored.order.seller,
        });
    },
    async list(q) {
      const { PinataSDK } = await import("pinata");
      const sdk = new PinataSDK({ pinataJwt: env.PINATA_JWT, pinataGateway: env.PINATA_GATEWAY });
      const keyvalues: Record<string, string> = { [ORDER_TAG]: "1" };
      if (q.collection) keyvalues.collection = q.collection;
      if (q.tokenId !== undefined) keyvalues.tokenId = q.tokenId.toString();
      if (q.seller) keyvalues.seller = q.seller;
      const out: IndexedOrder[] = [];
      // The iterator pages as it goes, so breaking at the cap is what actually bounds the work:
      // slicing afterwards would already have fetched and parsed every pin in the index.
      for await (const f of sdk.files.public.list().keyvalues(keyvalues)) {
        if (out.length >= q.limit) break;
        try {
          const { data } = await sdk.gateways.public.get(f.cid);
          out.push({ id: f.id, stored: parseStoredOrder(typeof data === "string" ? JSON.parse(data) : data) });
        } catch {
          // A pin we cannot read or parse is not a listing. Skip it rather than fail the whole feed.
        }
      }
      return out;
    },
    async remove(ids) {
      if (!ids.length) return;
      const { PinataSDK } = await import("pinata");
      const sdk = new PinataSDK({ pinataJwt: env.PINATA_JWT, pinataGateway: env.PINATA_GATEWAY });
      await sdk.files.public.delete(ids);
    },
  };
}

/**
 * The order a buyer should be handed for one token: the newest one the chain would still accept.
 * A seller can hold several live orders at different prices (signing a new one does not void the
 * old), so "newest" means highest nonce — the same ordering the contract's watermark uses.
 */
export function pickLiveOrder(
  orders: IndexedOrder[],
  seller: Address,
  spentUpTo: bigint,
  now: bigint,
): StoredOrder | null {
  let best: StoredOrder | null = null;
  for (const { stored } of orders) {
    const o = stored.order;
    // `spentUpTo` is this seller's watermark, so it says nothing about anyone else's orders. A former
    // owner's pin can carry a higher nonce than the current owner's real listing and would win.
    if (o.seller.toLowerCase() !== seller.toLowerCase()) continue;
    if (o.nonce <= spentUpTo) continue;
    if (now < o.signedAt || now >= o.expiry) continue;
    if (!best || o.nonce > best.order.nonce) best = stored;
  }
  return best;
}
