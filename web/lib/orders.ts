// Signed listing orders for SoukMarketV2. The seller keeps the NFT, approves this market for one
// token, and signs an order. Nothing here is authoritative: the contract decides whether an order
// fills. An order we serve may already be spent, cancelled or stale, and the fill reverts saying so.
import { encodeFunctionData, erc721Abi, isAddress, keccak256, toBytes, zeroHash, type Address, type Hex, type TypedDataDomain } from "viem";

/** Mirrors SoukMarketV2.MAX_ORDER_DURATION. A listing may stay fillable for at most 30 days. */
export const MAX_ORDER_DURATION = 30n * 24n * 60n * 60n;

/** Mirrors SoukMarketV2.MAX_NONCE_SKEW: how far ahead of the clock the contract accepts a nonce. */
export const MAX_NONCE_SKEW = 24n * 60n * 60n;

/**
 * How far ahead of the clock Souk itself accepts a nonce: a minute, for clock drift between servers.
 * Much tighter than the contract's day on purpose. `cancel` retires up to the clock plus this, so
 * every order Souk accepted is covered by it; with the contract's day, an order nonced ahead would
 * survive a cancel that told the seller it had ended the listing.
 */
export const MAX_NONCE_AHEAD_MS = 60_000n;

const UINT256 = 2n ** 256n;
const UINT64 = 2n ** 64n;

/** The EIP-712 struct, field for field and in the order the contract hashes them. */
export const ORDER_TYPES = {
  Order: [
    { name: "seller", type: "address" },
    { name: "collection", type: "address" },
    { name: "tokenId", type: "uint256" },
    { name: "price", type: "uint256" },
    { name: "reservedFor", type: "bytes32" },
    { name: "signedAt", type: "uint64" },
    { name: "expiry", type: "uint64" },
    { name: "nonce", type: "uint256" },
  ],
} as const;

export type SignedOrderFields = {
  seller: Address;
  collection: Address;
  tokenId: bigint;
  price: bigint;
  reservedFor: Hex;
  signedAt: bigint;
  expiry: bigint;
  nonce: bigint;
};

/** The EIP-712 encodeType string. Must equal the literal the contract keccak256s. */
export function encodedOrderType(): string {
  return `Order(${ORDER_TYPES.Order.map((f) => `${f.type} ${f.name}`).join(",")})`;
}

export function orderDomain(market: Address): TypedDataDomain {
  return { name: "Souk", version: "2", chainId: 56, verifyingContract: market };
}

/** What the wallet signs. Hand this to `baw sign-message` as EIP-712 typed data. */
export function orderTypedData(order: SignedOrderFields, market: Address) {
  return {
    domain: orderDomain(market),
    types: ORDER_TYPES,
    primaryType: "Order",
    message: order,
  } as const;
}

/**
 * The contract's own rules, checked before the user signs, so a refusal costs them nothing.
 * Returns the reason to show, or null when the order is well formed.
 */
export function checkOrder(order: SignedOrderFields, now?: bigint): string | null {
  if (!isAddress(order.seller)) return "seller must be a wallet address";
  if (!isAddress(order.collection)) return "collection must be a contract address";
  // Out-of-range values used to surface as a bad-signature error from deep inside viem.
  if (order.tokenId < 0n || order.tokenId >= UINT256) return "tokenId does not fit in a uint256";
  if (order.price >= UINT256) return "price does not fit in a uint256";
  if (order.nonce < 0n || order.nonce >= UINT256) return "nonce does not fit in a uint256";
  if (order.signedAt < 0n || order.signedAt >= UINT64 || order.expiry < 0n || order.expiry >= UINT64) {
    return "signedAt and expiry must be in range for a uint64";
  }
  if (order.price <= 0n) return "price must be more than zero";
  if (order.expiry <= order.signedAt) return "expiry must be after the order was signed";
  if (order.expiry - order.signedAt > MAX_ORDER_DURATION) {
    return "a listing can stay live for at most 30 days";
  }
  if (now !== undefined) {
    // A future-dated order is refused on-chain until its start, so publishing one only wastes the
    // gas of everyone who tries. Worse, it is how a seller schedules a listing far ahead and gets
    // filled later at a price signed long before.
    if (order.signedAt > now) return "a listing cannot be dated in the future";
    if (order.nonce === 0n || order.nonce > now * 1000n + MAX_NONCE_AHEAD_MS) {
      return "nonce must be the millisecond clock, and not ahead of it";
    }
  }
  return null;
}

/** The seller's single transaction: approve this market for exactly one token. */
export function buildApproveTx(
  market: Address,
  collection: Address,
  tokenId: bigint,
): { to: Address; value: string; inputData: Hex } {
  return {
    to: collection,
    value: "0",
    inputData: encodeFunctionData({ abi: erc721Abi, functionName: "approve", args: [market, tokenId] }),
  };
}

export type BuildOrderArgs = {
  seller: Address;
  collection: Address;
  tokenId: bigint;
  price: bigint;
  /** How long the listing stays fillable. At most 30 days, the contract's own cap. */
  days: number;
  reservedForHandle?: string;
  now?: bigint;
  nonce?: bigint;
};

/**
 * Fill in the fields the seller signs. Throws the reason if the order would be refused on-chain,
 * so the refusal happens before the wallet ever asks the person to sign.
 *
 * The nonce defaults to the clock in milliseconds: the contract only needs it to be a value this
 * seller has not spent, and there is no on-chain counter to read, so a per-listing timestamp is
 * both unique in practice and checkable with `nonceUsed(seller, nonce)` before it is handed out.
 */
export function buildOrder(args: BuildOrderArgs): SignedOrderFields {
  const now = args.now ?? BigInt(Math.floor(Date.now() / 1000));
  // Lowercase, the form the index parses to and every lookup uses. EIP-712 encodes an address as
  // 20 bytes, so the case never changes the digest - it only changes whether lookups find the pin.
  const order: SignedOrderFields = {
    seller: args.seller.toLowerCase() as Address,
    collection: args.collection.toLowerCase() as Address,
    tokenId: args.tokenId,
    price: args.price,
    reservedFor: args.reservedForHandle ? keccak256(toBytes(args.reservedForHandle)) : zeroHash,
    signedAt: now,
    expiry: now + BigInt(Math.trunc(args.days)) * 86_400n,
    nonce: args.nonce ?? BigInt(Date.now()),
  };
  const bad = checkOrder(order);
  if (bad) throw new Error(bad);
  return order;
}

/**
 * Where a `list` goes. Souk Chests always stays on the escrow market: the deployed SoukChests
 * contract is immutably wired to it and reads its sale log to award the Buy and Sell chests, so a
 * chest sold anywhere else would earn nobody anything. Without SOUK_MARKET_V2 set, nothing moves —
 * deploying the contract is not the same as switching it on.
 */
export function listRoute(o: { collection: Address; chests?: Address; marketV2?: Address }): "escrow" | "order" {
  if (!o.marketV2) return "escrow";
  if (o.chests && o.collection.toLowerCase() === o.chests.toLowerCase()) return "escrow";
  return "order";
}

/** The order with its bigints as decimal strings, so it survives JSON. */
export function jsonOrderFields(o: SignedOrderFields) {
  return {
    seller: o.seller,
    collection: o.collection,
    tokenId: o.tokenId.toString(),
    price: o.price.toString(),
    reservedFor: o.reservedFor,
    signedAt: o.signedAt.toString(),
    expiry: o.expiry.toString(),
    nonce: o.nonce.toString(),
  };
}

/** The EIP-712 domain struct, in the field order SoukMarketV2.domainSeparator() hashes. */
const EIP712_DOMAIN_TYPE = [
  { name: "name", type: "string" },
  { name: "version", type: "string" },
  { name: "chainId", type: "uint256" },
  { name: "verifyingContract", type: "address" },
] as const;

/**
 * EIP-712 typed data in a JSON-safe shape. `EIP712Domain` is listed in `types` because
 * eth_signTypedData_v4 signers expect it there; it describes the domain that is hashed anyway, so
 * listing it never changes the digest.
 */
export function orderSignRequest(order: SignedOrderFields, market: Address) {
  return {
    domain: orderDomain(market),
    types: { EIP712Domain: EIP712_DOMAIN_TYPE, ...ORDER_TYPES },
    primaryType: "Order" as const,
    message: jsonOrderFields(order),
  };
}

/**
 * The whole eth_signTypedData_v4 request `baw sign-message preview --message` takes: the signer's
 * address and the typed data as a JSON string. Not bare typed data - baw refuses that shape.
 */
export function signMessage(order: SignedOrderFields, market: Address): string {
  return JSON.stringify({
    method: "eth_signTypedData_v4",
    params: [order.seller, JSON.stringify(orderSignRequest(order, market))],
  });
}

/**
 * The exact command to sign this order, to run verbatim like a plan's `command`. Single-quoted for
 * POSIX shells and PowerShell; the JSON holds only addresses, hex, decimal digits and fixed words,
 * so it can never contain the quote that would end the string.
 */
export function signCommand(order: SignedOrderFields, market: Address): string {
  return `baw sign-message preview --binanceChainId 56 --signType EIP712 --message '${signMessage(order, market)}' --json`;
}

/**
 * Where a cancel retires to: past every nonce Souk would accept at this moment (the clock plus
 * MAX_NONCE_AHEAD_MS), and always above the current watermark, which the contract requires.
 * Anything less lets an order nonced slightly ahead outlive a cancel that reported success.
 */
export function cancelPoint(nowMs: bigint, spentUpTo: bigint): bigint {
  const covered = nowMs + MAX_NONCE_AHEAD_MS;
  return covered > spentUpTo ? covered : spentUpTo + 1n;
}

/**
 * The nonce for a new listing: the clock, unless a recent cancel left the watermark ahead of it, in
 * which case one above the watermark - otherwise the new order would be retired on arrival.
 */
export function nextNonce(nowMs: bigint, spentUpTo: bigint): bigint {
  return nowMs > spentUpTo ? nowMs : spentUpTo + 1n;
}
