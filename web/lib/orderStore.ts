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

/**
 * The one 65-byte form the contract accepts, from any form an agent is likely to hold.
 *
 * `baw sign-message` returns `signature` as r||s - 64 bytes, no 0x - and the recovery id separately
 * as `signatureRecovery` "00"/"01". Glued together by hand that gives v = 0/1, which the contract's
 * ECDSA.recover rejects outright; it needs v = 27 + recovery id. All three shapes (baw's split form,
 * 65 bytes with v 0/1, 65 bytes with v 27/28) are the SAME signature, so they normalise to one form -
 * unlike a high-s twin, which is a different signature and is still refused.
 */
function normaliseSignature(raw: unknown, recovery: unknown): Hex {
  if (typeof raw !== "string") throw new Error("signature must be hex");
  const body = raw.startsWith("0x") ? raw.slice(2) : raw;
  if (!/^[0-9a-fA-F]+$/.test(body)) throw new Error("signature must be hex");
  let v: number;
  if (body.length === 128) {
    const rec = typeof recovery === "number" ? recovery : typeof recovery === "string" ? parseInt(recovery, 16) : NaN;
    if (rec !== 0 && rec !== 1) {
      throw new Error("signatureRecovery must be 0 or 1, as baw sign-message returns it, when signature is r||s");
    }
    v = 27 + rec;
  } else if (body.length === 130) {
    v = parseInt(body.slice(128), 16);
    if (v === 0 || v === 1) v += 27;
  } else {
    throw new Error("signature must be 64 bytes (r||s, with signatureRecovery) or 65 bytes of hex");
  }
  const sig = `0x${body.slice(0, 128).toLowerCase()}${v.toString(16).padStart(2, "0")}` as Hex;
  if (!isCanonicalSignature(sig)) {
    throw new Error("signature must be canonical (v of 27 or 28, low s), the only form the contract accepts");
  }
  return sig;
}

/** Parse untrusted JSON into an order, or throw naming the first bad field. */
export function parseStoredOrder(input: unknown): StoredOrder {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    throw new Error("expected an order object");
  }
  const { order, signature: rawSignature, signatureRecovery } = input as Record<string, unknown>;
  if (typeof order !== "object" || order === null || Array.isArray(order)) {
    throw new Error("expected an order object");
  }
  const signature = normaliseSignature(rawSignature, signatureRecovery);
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
  /** What AgentIdLib.handle checks: a registry balance and a non-empty handle. */
  sellerHasAgentId: boolean;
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
  if (!state.sellerHasAgentId) return "the seller no longer holds an Agent ID";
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

/** The seller, token and chain facts a pin is judged against. */
export type PinQuery = {
  seller: Address;
  collection: Address;
  tokenId: bigint;
  spentUpTo: bigint;
  now: bigint;
};

const sameToken = (o: SignedOrderFields, q: Pick<PinQuery, "seller" | "collection" | "tokenId">) =>
  o.seller.toLowerCase() === q.seller.toLowerCase() &&
  o.collection.toLowerCase() === q.collection.toLowerCase() &&
  o.tokenId === q.tokenId;

/**
 * Outstanding: the chain could still fill it, now or once its start arrives. The exact complement of
 * prunable, so every pin is one or the other and none is ever both.
 */
const outstanding = (o: SignedOrderFields, spentUpTo: bigint, now: bigint) => o.nonce > spentUpTo && now < o.expiry;

/**
 * True when the chain can never fill this order again: retired (nonce at or below the watermark,
 * which only rises) or expired. Unlike a missing approval or a moved token, neither can be undone,
 * so a pin in this state can be deleted without hiding anything a buyer could still take.
 */
export function canNeverFill(o: SignedOrderFields, spentUpTo: bigint, now: bigint): boolean {
  return !outstanding(o, spentUpTo, now);
}

/**
 * This seller's pins for this token that can never fill again: retired on-chain (nonce at or below
 * the watermark, which only rises) or expired. Never a pin the chain could still fill - deleting one
 * of those would hide a live obligation that anyone holding its signature could still take.
 */
export function prunableIds(existing: IndexedOrder[], q: PinQuery): string[] {
  return existing
    .filter((e) => sameToken(e.stored.order, q) && !outstanding(e.stored.order, q.spentUpTo, q.now))
    .map((e) => e.id);
}

/**
 * Why `incoming` cannot be stored yet, or null. One outstanding signed listing per seller per token:
 * it bounds the index by real approved tokens, makes a seller cancel before relisting (so an old,
 * cheaper order can't be left live behind a new price), and turns away a duplicate or a re-signed copy.
 */
export function liveConflict(
  existing: IndexedOrder[],
  incoming: SignedOrderFields,
  q: Pick<PinQuery, "spentUpTo" | "now">,
): string | null {
  for (const { stored } of existing) {
    const o = stored.order;
    if (!sameToken(o, incoming) || !outstanding(o, q.spentUpTo, q.now)) continue;
    if (o.nonce === incoming.nonce) return "This order is already listed";
    return (
      "You already have a live listing for this token. Cancel it first - set-price does that for you - " +
      "and post the new one after the cancel confirms."
    );
  }
  return null;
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
