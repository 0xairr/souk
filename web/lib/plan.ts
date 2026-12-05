// The agent plan API: turns "list my Relay #714 for 0.02" into the exact transaction, a ready
// `baw contract-call preview` command and a plain-English summary. Every plan is simulated with eth_call from
// the user's own address first; a plan that would revert comes back as ok:false with a plain reason instead.
import { loadConfig } from "./config";
import { buildApproveTx, buildOrder, cancelPoint, listRoute, nextNonce, orderSignRequest, signCommand } from "./orders";
import { pickLiveOrder, pinataOrderIndex } from "./orderStore";
import { BaseError, decodeErrorResult, encodeAbiParameters, encodeFunctionData, erc721Abi, formatEther, isAddress, keccak256, parseEther, toBytes, zeroAddress, zeroHash, pad, type Abi, type Address, type Hex } from "viem";
import { IS_WALLET, LIST_ENTRY } from "./dropConfig";
import { agentIdRegistryAbi, soukChestsAbi, soukDropAbi, soukLaunchpadAbi, soukMarketAbi, soukMarketV2Abi } from "./abi";
import { multicallAll, type ReaderCtx } from "./chain";
import { nameRisk, siteUrl } from "./prompts";
import { tierOfArt } from "./campaign";
import { dropVersion, isSoukDrop, readDropInfo } from "./drops";

export const PLAN_ACTIONS = [
  "list",
  "buy",
  "cancel",
  "set-price",
  "offer",
  "collection-offer",
  "accept",
  "cancel-offer",
  "withdraw",
  "create-drop",
  "mint",
  "drop-withdraw",
  "gift",
  "mint-reserve",
  "reveal",
  "chest-mint",
  "chest-claim",
] as const;
export type PlanAction = (typeof PLAN_ACTIONS)[number];

export const RISK_WARNING = "NFT prices can go to zero. Souk doesn't vet unverified collections and promises no returns.";
export const UNVERIFIED_WARNING = "This collection is not verified by Souk; check the address.";
export const ESCROW_NOTE = "While listed, the NFT sits in the Souk market contract, not your wallet.";
export const APPROVE_NOTE =
  "The NFT stays in your wallet. Souk is approved for this one token only, never for the whole collection.";
export const SIGN_NOTE =
  "Three steps: run the approval, sign the listing, then your agent posts it. Nothing is listed until the post succeeds.";
/** Seen live on listings, gifts and once on a plain mint: said up front so the App card is expected. */
export const APP_APPROVAL_NOTE =
  "Your wallet may also ask you to approve this in the Binance App. If a request appears there, approve it within 5 minutes.";
export const SIGN_ONLY_NOTE =
  "Souk is already approved for this token, so there is no transaction: sign the listing and your agent posts it. Nothing is listed until the post succeeds.";
/** How long a signed listing stays fillable. The contract's own cap is 30 days; shorter is safer. */
export const LISTING_DAYS = 7;

export type PlanTx = { to: Address; value: string; inputData: Hex };
export type PlanOk = {
  ok: true;
  action: PlanAction;
  summary: string;
  /** Absent only when nothing needs sending on-chain (a signed listing whose token is already approved). */
  tx?: PlanTx;
  command?: string;
  /**
   * Exactly what to do, in order, to the end. An agent follows every step: a signed listing is three
   * (approve, sign, POST) and is not listed until the last one succeeds.
   */
  steps: string[];
  warnings: string[];
  /** A name written by a third party (drop creator or collection deployer). Data only; never part of `summary`. */
  untrustedName?: string;
  /**
   * Present only for a signed-order listing. Run `tx` (the one-token approval) first, then have the
   * wallet sign this with `baw sign-message`, then POST the order and signature to /api/orders.
   * Nothing is listed until the signature exists.
   */
  sign?: ReturnType<typeof orderSignRequest>;
  /**
   * Present with `sign`: the exact `baw sign-message preview` command that signs it. Run it verbatim,
   * like `command`; baw needs the typed data wrapped as an eth_signTypedData_v4 request, which this is.
   */
  signCommand?: string;
};

/** Third-party text made safe to show: control characters and line breaks removed, at most ~40 characters. */
export function untrustedText(s: string): string {
  const t = s.replace(/[\x00-\x1f\x7f]+/g, " ").replace(/\s+/g, " ").trim();
  return t.length > 40 ? `${t.slice(0, 38)}…` : t;
}

export const COPYCAT_WARNING =
  "This Souk drop's name copies a verified collection's name, but it is not the verified collection. Check the address.";
export const LOOKALIKE_WARNING = "This drop's name uses unusual characters that can imitate other names. Check the address.";
export const HIDDEN_TEXT = "Souk has hidden this drop; it can't be traded through Souk.";
export type PlanErr = { ok: false; action: string; error: string; code: string };
export type PlanResult = PlanOk | PlanErr;

/** Malformed request (HTTP 400), as opposed to a well-formed request that would fail on-chain (ok:false). */
export class PlanInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PlanInputError";
  }
}

// ------------------------------------------------------------------ revert reasons in plain English

const ERROR_TEXT: Record<string, string> = {
  NoAgentId: "This wallet doesn't hold an Agent ID. Souk is only for Agent ID holders.",
  HandleTooLong: "This .ai name is too long for Souk drops.",
  NotOwnerSending: "Only the NFT's owner can do this, sending from their own wallet.",
  BadData: "The transfer data is malformed.",
  NotReceived: "The market did not receive the NFT.",
  AlreadyListed: "This NFT is already listed.",
  ZeroPrice: "The price must be more than 0.",
  NotListed: "This NFT isn't listed on Souk.",
  NotSeller: "Only the seller can do this.",
  WrongPayment: "The amount sent doesn't match the price.",
  OwnListing: "You can't buy your own listing.",
  NotReservedForYou: "This listing is reserved for another .ai name.",
  UnknownName: "That .ai name isn't an Agent ID.",
  SelfGift: "That .ai name is yours; a gift has to go to someone else.",
  NothingOwed: "Souk isn't holding any BNB for this wallet.",
  PaymentFailed: "Sending the BNB to this wallet failed.",
  BadExpiry: "Offers must last between 1 and 30 days.",
  ZeroAmount: "The offer must be more than 0 BNB.",
  OfferNotOpen: "This offer is no longer open.",
  OfferExpired: "This offer has expired.",
  OfferMismatch: "This offer is for a different NFT or collection.",
  OwnOffer: "You can't accept your own offer.",
  NotYourOffer: "Only the offer's maker can cancel it before it expires.",
  ZeroQty: "Mint at least 1.",
  NotStarted: "This drop's mint hasn't started yet.",
  Ended: "This drop's mint has ended.",
  NotAllowlisted: "Your .ai name isn't on this drop's allowlist.",
  NotOnPhaseList: "Your .ai name isn't on the list for the phase that is open now.",
  OverPerPerson: "That's more than this drop allows per person.",
  SoldOut: "There aren't enough left in this drop.",
  NotCreator: "Only the drop's creator can do this.",
  NotAllowlistDrop: "This drop has no allowlist.",
  WithdrawFailed: "Sending the proceeds to the creator failed.",
  AlreadyMinted: "This wallet already minted its free Souk Chest (one per Agent ID).",
  AlreadyClaimed: "This wallet already claimed the chest for that task.",
  NotYours: "That market record isn't yours to claim from.",
  NotEligible: "That market record doesn't qualify for a chest.",
  PairUsed: "You and the other person already earned a chest from a different trade or gift; a pair counts once.",
  AllClaimed: "All 190 claimable chests are gone.",
  ERC721NonexistentToken: "That token doesn't exist.",
  ERC721IncorrectOwner: "This wallet doesn't own that NFT.",
  ERC721InsufficientApproval: "This wallet can't move that NFT.",
  ERC721InvalidReceiver: "The NFT contract refused the transfer.",
};

const CONFIG_HINT: Record<string, string> = {
  name: "Use 1-64 characters without quotes, backslashes or line breaks.",
  symbol: "Use 1-16 characters without quotes, backslashes or line breaks.",
  description: "Use at most 1000 characters without quotes, backslashes or line breaks.",
  image: "Use an ipfs:// link or a data:image/ URI of at most 6,144 bytes (a collection needs an ipfs:// folder ending in /).",
  imageExt: "A collection needs a file extension like .png; a single-image drop needs none.",
  maxSupply: "Use 1 to 100,000.",
  perPerson: "Use 1 to 100, and no more than the supply.",
  end: "The end must be after the start.",
  allowlist: "Use at most 200 names.",
  phases: "Check the phases: GTD first, each at least 10 minutes, GTD spots must fit in the supply, at most 200 names in total.",
  start: "With phases, set a main start time at least 10 minutes after the last phase starts.",
};

const LIB_ERRORS = [
  { type: "error", name: "NoAgentId", inputs: [] },
  { type: "error", name: "HandleTooLong", inputs: [] },
] as const;

const ERRORS_ABI: Abi = (() => {
  const seen = new Set<string>();
  const out: Abi[number][] = [];
  for (const item of [...soukMarketAbi, ...soukDropAbi, ...soukLaunchpadAbi, ...soukChestsAbi, ...LIB_ERRORS] as Abi) {
    if (item.type === "error" && !seen.has(item.name)) {
      seen.add(item.name);
      out.push(item);
    }
  }
  return out;
})();

function revertData(err: unknown): Hex | undefined {
  if (!(err instanceof BaseError)) return undefined;
  const found = err.walk((e) => {
    const d = (e as { data?: unknown }).data;
    return typeof d === "string" ? d.startsWith("0x") : typeof (d as { data?: unknown })?.data === "string";
  }) as { data?: unknown } | null;
  const d = found?.data;
  if (typeof d === "string") return d as Hex;
  const inner = (d as { data?: unknown })?.data;
  return typeof inner === "string" ? (inner as Hex) : undefined;
}

function explainRevert(action: string, err: unknown): PlanErr {
  const message = err instanceof BaseError ? `${err.shortMessage} ${err.details ?? ""}` : String(err);
  if (/exceeds the balance|insufficient funds/i.test(message)) {
    return { ok: false, action, code: "INSUFFICIENT_FUNDS", error: "This wallet doesn't have enough BNB to pay for this and its gas." };
  }
  const data = revertData(err);
  if (data && data !== "0x") {
    try {
      const decoded = decodeErrorResult({ abi: ERRORS_ABI, data });
      if (decoded.errorName === "BadConfig") {
        const field = String(decoded.args?.[0] ?? "");
        return { ok: false, action, code: "BadConfig", error: `The drop's ${field} isn't allowed. ${CONFIG_HINT[field] ?? ""}`.trim() };
      }
      const text = ERROR_TEXT[decoded.errorName];
      if (text) return { ok: false, action, code: decoded.errorName, error: text };
      return { ok: false, action, code: decoded.errorName, error: `The transaction would fail on-chain (${decoded.errorName}).` };
    } catch {
      // not one of ours
    }
  }
  const short = err instanceof BaseError ? err.shortMessage : String(err);
  return { ok: false, action, code: "REVERTED", error: `The transaction would fail on-chain: ${short}` };
}

// ------------------------------------------------------------------ params

const fail = (action: string, code: string, error: string): PlanErr => ({ ok: false, action, code, error });

function addr(p: URLSearchParams, key: string): Address {
  const v = p.get(key)?.trim();
  if (!v || !isAddress(v, { strict: false })) throw new PlanInputError(`${key} must be a 0x address`);
  return v.toLowerCase() as Address;
}

function uint(p: URLSearchParams, key: string): bigint {
  const v = p.get(key)?.trim();
  if (!v || !/^\d{1,78}$/.test(v)) throw new PlanInputError(`${key} must be a whole number`);
  return BigInt(v);
}

function bnb(p: URLSearchParams, key: string): bigint {
  const v = p.get(key)?.trim();
  if (!v || !/^\d{1,12}(\.\d{1,18})?$/.test(v)) throw new PlanInputError(`${key} must be an amount in BNB, like 0.01`);
  return parseEther(v);
}

const fmt = (wei: bigint) => formatEther(wei);

// ------------------------------------------------------------------ builders (pure)

/**
 * The ordered instructions every plan carries. They live in the JSON the agent reads, so an agent that
 * never opened skill.md still finishes the job. The copy-paste sentence used to say "send the
 * transaction with baw contract-call", and agents listing on V2 did just that - sent the approval and
 * stopped, so no listing was ever created. A signed listing is not done until the POST says ok.
 */
export function planSteps(o: { tx: boolean; sign: boolean; reprice: boolean }, site: string): string[] {
  const yes = "Show the user `summary` and every line of `warnings`, and wait for their explicit yes.";
  const out: string[] = [];
  if (o.tx) {
    out.push(
      `${yes} Then run \`command\` (baw contract-call preview), show the user the preview's parsed transaction and risks, and run \`baw contract-call execute --requestId {requestId} --json\`. A tx hash means submitted; if it returns PENDING_CONFIRMATION instead, the user approves it in the Binance App.`,
    );
  }
  if (o.sign) {
    out.push(
      `${o.tx ? "" : `${yes} `}Run \`signCommand\` exactly (baw sign-message preview), show the user the parsed message, and run \`baw sign-message execute --requestId {requestId} --json\`. If it returns PENDING_CONFIRMATION, the user approves it in the Binance App; then fetch the result with \`baw sign-message result --order-id {orderId} --json\`.`,
    );
    out.push(
      `POST ${site}/api/orders with {"order": {sign.message}, "signature": "{signature}", "signatureRecovery": "{signatureRecovery}"}, the last two exactly as baw returned them. It is not listed until this returns {"ok": true}; only then tell the user it is listed. Read views are cached, so a GET right after can still show the old state; the POST's reply is the confirmation.` +
        (o.reprice
          ? " A 409 saying the old listing is still live means the cancel has not confirmed yet: wait a few seconds and POST again."
          : ""),
    );
  }
  return out.map((step, i) => `${i + 1}. ${step}`);
}

export function bawCommand(from: Address, tx: PlanTx): string {
  return `baw contract-call preview --binanceChainId 56 --from ${from} --to ${tx.to} --value ${tx.value} --inputData ${tx.inputData} --json`;
}

export function buildListTx(
  market: Address,
  o: { from: Address; collection: Address; tokenId: bigint; price: bigint; reservedFor?: string },
): PlanTx {
  const data = encodeAbiParameters(
    [{ type: "uint8" }, { type: "uint256" }, { type: "bytes32" }],
    [1, o.price, o.reservedFor ? keccak256(toBytes(o.reservedFor)) : zeroHash],
  );
  return {
    to: o.collection,
    value: "0",
    inputData: encodeFunctionData({ abi: erc721Abi, functionName: "safeTransferFrom", args: [o.from, market, o.tokenId, data] }),
  };
}

/** Gift: send the NFT through the market's hook with the recipient's .ai name; the contract resolves the name. */
export function buildGiftTx(market: Address, o: { from: Address; collection: Address; tokenId: bigint; to: string }): PlanTx {
  const data = encodeAbiParameters([{ type: "uint8" }, { type: "string" }], [3, o.to]);
  return {
    to: o.collection,
    value: "0",
    inputData: encodeFunctionData({ abi: erc721Abi, functionName: "safeTransferFrom", args: [o.from, market, o.tokenId, data] }),
  };
}

function buildAcceptViaHookTx(market: Address, o: { from: Address; collection: Address; tokenId: bigint; offerId: bigint }): PlanTx {
  const data = encodeAbiParameters([{ type: "uint8" }, { type: "uint256" }], [2, o.offerId]);
  return {
    to: o.collection,
    value: "0",
    inputData: encodeFunctionData({ abi: erc721Abi, functionName: "safeTransferFrom", args: [o.from, market, o.tokenId, data] }),
  };
}

function marketTx(market: Address, value: bigint, data: Hex): PlanTx {
  return { to: market, value: value.toString(), inputData: data };
}

// ------------------------------------------------------------------ the planner

type DropJson = {
  name: string;
  symbol: string;
  description?: string;
  image: string;
  imageExt?: string;
  perTokenImage?: boolean;
  maxSupply: number;
  perPerson: number;
  price?: string;
  start?: number;
  end?: number;
  allowlist?: string[];
  phases?: { kind: "gtd" | "fcfs"; start: number; price?: string; perPerson: number; names: string[] }[];
  reserve?: number;
  revealable?: boolean;
};

/** SoukDrop list key: keccak256 of a .ai name, or a wallet address left-padded to 32 bytes (SoukDrop.walletKey). */
function listKey(entry: string): Hex {
  return IS_WALLET.test(entry) ? pad(entry as Hex, { size: 32 }) : keccak256(toBytes(entry));
}

function parseDropConfig(raw: string | null) {
  if (!raw) throw new PlanInputError("config is required (base64url JSON)");
  let c: DropJson;
  try {
    c = JSON.parse(Buffer.from(raw, "base64url").toString("utf8"));
  } catch {
    throw new PlanInputError("config must be base64url-encoded JSON");
  }
  const str = (v: unknown, k: string) => {
    if (typeof v !== "string") throw new PlanInputError(`config.${k} must be text`);
    return v;
  };
  const int = (v: unknown, k: string, dflt?: number) => {
    if (v === undefined && dflt !== undefined) return dflt;
    if (typeof v !== "number" || !Number.isInteger(v) || v < 0) throw new PlanInputError(`config.${k} must be a whole number`);
    return v;
  };
  const price = c.price === undefined ? "0" : str(c.price, "price");
  if (!/^\d{1,12}(\.\d{1,18})?$/.test(price)) throw new PlanInputError("config.price must be an amount in BNB, like 0.01");
  const allow = c.allowlist ?? [];
  if (!Array.isArray(allow) || allow.some((h) => typeof h !== "string" || !LIST_ENTRY.test(h))) {
    throw new PlanInputError("config.allowlist must be a list of .ai names (without .ai) or 0x wallet addresses");
  }
  const rawPhases = c.phases ?? [];
  if (!Array.isArray(rawPhases)) throw new PlanInputError("config.phases must be a list");
  const phases = rawPhases.map((ph, i) => {
    if (ph?.kind !== "gtd" && ph?.kind !== "fcfs") throw new PlanInputError(`config.phases[${i}].kind must be "gtd" or "fcfs"`);
    const pp = ph.price === undefined ? "0" : str(ph.price, `phases[${i}].price`);
    if (!/^\d{1,12}(\.\d{1,18})?$/.test(pp)) throw new PlanInputError(`config.phases[${i}].price must be an amount in BNB`);
    if (!Array.isArray(ph.names) || ph.names.some((h) => typeof h !== "string" || !LIST_ENTRY.test(h))) {
      throw new PlanInputError(`config.phases[${i}].names must be .ai names (without .ai) or 0x wallet addresses`);
    }
    return {
      handles: ph.names.filter((h) => !IS_WALLET.test(h)),
      phase: {
        kind: ph.kind === "gtd" ? 1 : 2,
        start: BigInt(int(ph.start, `phases[${i}].start`)),
        price: parseEther(pp),
        perPerson: int(ph.perPerson, `phases[${i}].perPerson`),
        names: ph.names.map(listKey),
      },
    };
  });
  return {
    handles: [...new Set([...allow.filter((h) => !IS_WALLET.test(h)), ...phases.flatMap((x) => x.handles)])],
    phaseCount: phases.length,
    cfg: {
      name: str(c.name, "name"),
      symbol: str(c.symbol, "symbol"),
      description: c.description === undefined ? "" : str(c.description, "description"),
      image: str(c.image, "image"),
      imageExt: c.imageExt === undefined ? "" : str(c.imageExt, "imageExt"),
      perTokenImage: c.perTokenImage === true,
      maxSupply: int(c.maxSupply, "maxSupply"),
      perPerson: int(c.perPerson, "perPerson"),
      price: parseEther(price),
      start: BigInt(int(c.start, "start", 0)),
      end: BigInt(int(c.end, "end", 0)),
      allowlist: allow.map(listKey),
      phases: phases.map((x) => x.phase),
      reserve: int(c.reserve, "reserve", 0),
      revealable: c.revealable === true,
    },
  };
}

export async function plan(ctx: ReaderCtx, actionRaw: string, p: URLSearchParams): Promise<PlanResult> {
  if (!(PLAN_ACTIONS as readonly string[]).includes(actionRaw)) {
    throw new PlanInputError(`unknown action "${actionRaw}"; use one of ${PLAN_ACTIONS.join(", ")}`);
  }
  const action = actionRaw as PlanAction;
  const from = addr(p, "from");
  const { client } = ctx;
  const market = { address: ctx.market, abi: soukMarketAbi } as const;

  // ---- validate everything we can before touching the chain
  let price = 0n;
  let days = 0;
  if (action === "list" || action === "set-price") {
    price = bnb(p, "price");
    if (price === 0n) return fail(action, "BAD_PRICE", "The price must be more than 0 BNB.");
  }
  if (action === "offer" || action === "collection-offer") {
    price = bnb(p, "amount");
    if (price === 0n) return fail(action, "BAD_PRICE", "The offer must be more than 0 BNB.");
    const d = p.get("days")?.trim() ?? "";
    if (!/^\d{1,3}$/.test(d)) throw new PlanInputError("days must be a whole number of days");
    days = Number(d);
    if (days < 1 || days > 30) return fail(action, "BAD_DAYS", "Offers must last between 1 and 30 days.");
  }
  const needsToken = ["list", "buy", "cancel", "set-price", "offer", "accept", "gift"].includes(action);
  // list or gift "my Souk Chest" with no tokenId: use a chest this wallet holds (a new holder rarely knows its number)
  const autoChest =
    (action === "list" || action === "gift") &&
    !p.get("tokenId")?.trim() && !!p.get("collection")?.trim() &&
    p.get("collection")?.trim().toLowerCase() === loadConfig().chests?.toLowerCase();
  let tokenId = needsToken && !autoChest ? uint(p, "tokenId") : 0n;
  const collection = ["list", "buy", "cancel", "set-price", "offer", "collection-offer", "gift"].includes(action)
    ? addr(p, "collection")
    : (zeroAddress as Address);
  let pickedNote: string | undefined;
  if (autoChest) {
    const { campaign } = await import("./data");
    const mine = ((await campaign())?.tokens ?? []).map((tk, i) => ({ id: BigInt(i + 1), tier: tierOfArt(tk.art), owner: tk.owner })).filter((tk) => tk.owner.toLowerCase() === from.toLowerCase());
    // only a Common is picked for you; a Rare or Legendary is listed or given only when asked for by number
    const pick = mine.find((tk) => tk.tier === "Common");
    if (!mine.length) return fail(action, "NOT_OWNER", "No Souk Chest found in this wallet. If you just minted, try again in a minute.");
    if (!pick) {
      const list = mine.map((tk) => `${tk.tier} #${tk.id}`).join(", ");
      return fail(action, "PICK_ONE", `Your chests are ${list}, none Common, so none was picked for you. To use one, add tokenId (and for a sale, choose your own price).`);
    }
    tokenId = pick.id;
    pickedNote = `Picked your Common chest #${pick.id}${mine.length > 1 ? ` (you hold ${mine.length}; add tokenId to choose another)` : ""}.`;
  }
  const reservedFor = p.get("reservedFor")?.trim().replace(/\.ai$/, "") || undefined;
  if (reservedFor !== undefined && !/^[a-z0-9]{1,64}$/.test(reservedFor)) {
    throw new PlanInputError("reservedFor must be a .ai name like bob");
  }
  const giftTo = action === "gift" ? (p.get("to")?.trim().toLowerCase().replace(/\.ai$/, "") ?? "") : "";
  if (action === "gift" && !/^[a-z0-9]{1,64}$/.test(giftTo)) throw new PlanInputError("to must be a .ai name like bob");
  const offerId = action === "accept" || action === "cancel-offer" ? uint(p, "offerId") : 0n;
  const drop = ["mint", "drop-withdraw", "mint-reserve", "reveal"].includes(action) ? addr(p, "drop") : (zeroAddress as Address);
  const qty = action === "mint" || action === "mint-reserve" ? uint(p, "qty") : 0n;
  // reveal: the new art, checked like art at creation (ipfs:// folder ending in "/" plus an extension, or one image)
  const revealArt =
    action === "reveal"
      ? (() => {
          const image = p.get("image")?.trim() ?? "";
          const imageExt = p.get("imageExt")?.trim() ?? "";
          const perTokenImage = p.get("perTokenImage") === "true";
          const ok = perTokenImage
            ? /^ipfs:\/\/[!-~]+\/$/.test(image) && /^\.[a-z0-9]{1,7}$/.test(imageExt)
            : /^(ipfs:\/\/|data:image\/)[ -~]+$/.test(image) && imageExt === "" && !/["\\]/.test(image);
          if (!ok) throw new PlanInputError("reveal needs image (ipfs://folder/ with perTokenImage=true and imageExt like .png, or one ipfs:// image)");
          return { image, imageExt, perTokenImage };
        })()
      : undefined;
  const dropConfig = action === "create-drop" ? parseDropConfig(p.get("config")) : undefined;
  // buy: the price the user saw when they copied the prompt; a changed price is refused, not silently paid
  const expectedPrice = action === "buy" && p.get("price") ? bnb(p, "price") : undefined;

  // ---- chain helpers
  const handleOf = async (a: Address) =>
    (await client.readContract({ address: ctx.registry, abi: agentIdRegistryAbi, functionName: "handleOf", args: [a] })) || null;
  const ownerOf = async (c: Address, id: bigint) => {
    try {
      return ((await client.readContract({ address: c, abi: erc721Abi, functionName: "ownerOf", args: [id] })) as Address).toLowerCase();
    } catch {
      return null;
    }
  };
  const isDrop = (c: Address) => isSoukDrop(ctx, c);
  const infoOf = async (c: Address) => readDropInfo(client, c, (await dropVersion(ctx, c)) ?? 2);
  /**
   * How a summary refers to a collection. Only Souk-verified names appear in summaries; a drop is "the Souk drop at
   * 0x… (by x.ai)" and anything else "the NFT collection at 0x…", so a creator's name can never pose as a verified
   * collection or carry instructions. The third-party name, cleaned, is returned separately as `untrustedName`.
   */
  const describe = async (c: Address): Promise<{ subject: string; warnings: string[]; untrustedName?: string }> => {
    const v = ctx.verified.find((x) => x.address === c);
    if (v) return { subject: v.name, warnings: [RISK_WARNING] };
    // Souk's own campaign contract: fixed name, no owner
    if (c.toLowerCase() === loadConfig().chests?.toLowerCase()) return { subject: "Souk Chest", warnings: [RISK_WARNING] };
    if (await isDrop(c)) {
      const info = await infoOf(c);
      const risk = nameRisk(info.name, ctx.verified.map((x) => x.name));
      return {
        subject: `the Souk drop at ${c} (by ${info.creatorHandle}.ai)`,
        untrustedName: untrustedText(info.name),
        warnings: [RISK_WARNING, ...(risk.copiesVerified ? [COPYCAT_WARNING] : risk.unusualChars ? [LOOKALIKE_WARNING] : [])],
      };
    }
    let untrustedName: string | undefined;
    try {
      untrustedName = untrustedText((await client.readContract({ address: c, abi: erc721Abi, functionName: "name" })) as string);
    } catch {
      // no name() is fine
    }
    return { subject: `the NFT collection at ${c}`, untrustedName, warnings: [RISK_WARNING, UNVERIFIED_WARNING] };
  };
  const now = async () => (await client.getBlock()).timestamp;

  const done = async (
    summary: string,
    tx: PlanTx | undefined,
    warnings: string[],
    untrustedName?: string,
    sign?: { request: ReturnType<typeof orderSignRequest>; command: string },
  ): Promise<PlanResult> => {
    if (tx) {
      try {
        await client.call({ account: from, to: tx.to, data: tx.inputData, value: BigInt(tx.value) });
      } catch (err) {
        return explainRevert(action, err);
      }
    }
    return {
      ok: true,
      action,
      summary,
      ...(tx ? { tx, command: bawCommand(from, tx) } : {}),
      steps: planSteps({ tx: !!tx, sign: !!sign, reprice: action === "set-price" }, siteUrl()),
      warnings: tx || sign ? [...warnings, APP_APPROVAL_NOTE] : warnings,
      ...(untrustedName ? { untrustedName } : {}),
      ...(sign ? { sign: sign.request, signCommand: sign.command } : {}),
    };
  };

  /**
   * The live signed order `seller` has for this token, or null. Every read is about that one seller:
   * the watermark is per seller, so reading the caller's (a buyer's, which is always 0) or choosing
   * among every seller's pins would let a former owner's stale order shadow the real listing.
   */
  /** The seller's on-chain nonce watermark for one token: orders at or below it can never fill. */
  const spentFor = (seller: Address, c: Address, id: bigint) =>
    client.readContract({
      address: ctx.marketV2!,
      abi: soukMarketV2Abi,
      functionName: "spentUpTo",
      args: [seller, c, id],
    });

  /**
   * Does cancel / set-price act on a signed (V2) listing? Decided from the chain alone, never the order
   * index: a failed index lookup must not send a V2 cancel to the escrow market, which would answer
   * "not listed" while the signed order stayed fillable. If the caller holds the escrow listing it is
   * escrow; otherwise any V2-route collection is V2, because retiring a watermark is harmless even
   * when no order exists.
   */
  const actsOnSignedOrder = async (c: Address, id: bigint) => {
    if (listRoute({ collection: c, chests: ctx.chests, marketV2: ctx.marketV2 }) !== "order") return false;
    const l = await client.readContract({ ...market, functionName: "getListing", args: [c, id] });
    return l.seller.toLowerCase() !== from.toLowerCase();
  };

  const liveOrder = async (c: Address, id: bigint, seller: Address) => {
    if (listRoute({ collection: c, chests: ctx.chests, marketV2: ctx.marketV2 }) !== "order") return null;
    const index = pinataOrderIndex();
    if (!index) return null;
    try {
      const [pins, spent] = await Promise.all([
        index.list({ limit: 20, collection: c, tokenId: id, seller }),
        spentFor(seller, c, id),
      ]);
      return pickLiveOrder(pins, seller, spent, await now());
    } catch {
      // The index or the V2 read failed. Only `buy` asks this, and answering "no signed order" just
      // falls through to the escrow market: no funds move, and escrow listings keep working.
      return null;
    }
  };

  // a drop Souk has hidden can't be traded or minted through Souk
  for (const c of [collection, drop]) if (ctx.hiddenDrops.has(c)) return fail(action, "HIDDEN", HIDDEN_TEXT);

  switch (action) {
    case "list": {
      const owner = await ownerOf(collection, tokenId);
      const d = await describe(collection);
      if (owner !== from) {
        const where = owner === ctx.market ? " It's listed on Souk already." : "";
        return fail(action, "NOT_OWNER", `This wallet doesn't own ${d.subject} #${tokenId}.${where}`);
      }
      if (reservedFor) {
        const target = await client.readContract({ address: ctx.registry, abi: agentIdRegistryAbi, functionName: "ownerOfHandle", args: [reservedFor] });
        if (target === zeroAddress) return fail(action, "UNKNOWN_NAME", `${reservedFor}.ai isn't an Agent ID.`);
      }
      if (listRoute({ collection, chests: ctx.chests, marketV2: ctx.marketV2 }) === "order") {
        const market = ctx.marketV2!;
        let order;
        try {
          const nonce = nextNonce(BigInt(Date.now()), await spentFor(from, collection, tokenId));
          order = buildOrder({ seller: from, collection, tokenId, price, days: LISTING_DAYS, reservedForHandle: reservedFor, nonce });
        } catch (err) {
          return fail(action, "BAD_PRICE", (err as Error).message);
        }
        const summary =
          `List ${d.subject} #${tokenId} on Souk for ${fmt(price)} BNB. It stays in your wallet. The listing lasts ${LISTING_DAYS} days unless you cancel it sooner.` +
          (reservedFor ? ` Only ${reservedFor}.ai can buy it.` : "");
        // An approval outlives a cancel, so a relist usually needs no transaction at all.
        const nft = { address: collection, abi: erc721Abi } as const;
        const [approvedTo, approvedAll] = await Promise.all([
          client.readContract({ ...nft, functionName: "getApproved", args: [tokenId] }).catch(() => zeroAddress),
          client.readContract({ ...nft, functionName: "isApprovedForAll", args: [from, market] }).catch(() => false),
        ]);
        const alreadyApproved = approvedAll === true || String(approvedTo).toLowerCase() === market.toLowerCase();
        return done(
          summary,
          alreadyApproved ? undefined : buildApproveTx(market, collection, tokenId),
          [...(pickedNote ? [pickedNote] : []), ...d.warnings, APPROVE_NOTE, alreadyApproved ? SIGN_ONLY_NOTE : SIGN_NOTE],
          d.untrustedName,
          { request: orderSignRequest(order, market), command: signCommand(order, market) },
        );
      }
      const summary =
        `List ${d.subject} #${tokenId} on Souk for ${fmt(price)} BNB. It moves into the Souk market contract until sold or cancelled; you can cancel any time. No approval needed.` +
        (reservedFor ? ` Only ${reservedFor}.ai can buy it.` : "");
      return done(summary, buildListTx(ctx.market, { from, collection, tokenId, price, reservedFor }), [...(pickedNote ? [pickedNote] : []), ...d.warnings, ESCROW_NOTE], d.untrustedName);
    }
    case "gift": {
      const owner = await ownerOf(collection, tokenId);
      const d = await describe(collection);
      if (owner !== from) {
        const where = owner === ctx.market ? " It's listed on Souk; cancel the listing first." : "";
        return fail(action, "NOT_OWNER", `This wallet doesn't own ${d.subject} #${tokenId}.${where}`);
      }
      // Resolved only to check the name; the address is never returned, and the contract resolves it again itself.
      const target = await client.readContract({ address: ctx.registry, abi: agentIdRegistryAbi, functionName: "ownerOfHandle", args: [giftTo] });
      if (target === zeroAddress) return fail(action, "UnknownName", `${giftTo}.ai isn't an Agent ID.`);
      if (target.toLowerCase() === from) return fail(action, "SelfGift", ERROR_TEXT.SelfGift);
      return done(
        `Give ${d.subject} #${tokenId} to ${giftTo}.ai for free. Souk looks up who owns ${giftTo}.ai on-chain and sends it straight to them. A gift can't be undone.`,
        buildGiftTx(ctx.market, { from, collection, tokenId, to: giftTo }),
        [...(pickedNote ? [pickedNote] : []), ...d.warnings],
        d.untrustedName,
      );
    }
    case "buy": {
      // The only person who can sell a token through a signed order is whoever owns it right now.
      const owner = await ownerOf(collection, tokenId);
      const signedListing = owner ? await liveOrder(collection, tokenId, owner as Address) : null;
      if (signedListing) {
        const o = signedListing.order;
        if (expectedPrice !== undefined && o.price !== expectedPrice) {
          return fail(action, "PRICE_CHANGED", `The price is now ${fmt(o.price)} BNB, not ${fmt(expectedPrice)} BNB. Check with the user before buying.`);
        }
        const d = await describe(collection);
        const seller = (await handleOf(o.seller)) ?? o.seller;
        return done(
          `Buy ${d.subject} #${tokenId} for ${fmt(o.price)} BNB from ${seller}.ai. It transfers straight from their wallet to yours.`,
          marketTx(
            ctx.marketV2!,
            o.price,
            encodeFunctionData({ abi: soukMarketV2Abi, functionName: "fillOrder", args: [o, signedListing.signature] }),
          ),
          d.warnings,
          d.untrustedName,
        );
      }
      const l = await client.readContract({ ...market, functionName: "getListing", args: [collection, tokenId] });
      if (l.seller === zeroAddress) return fail(action, "NotListed", ERROR_TEXT.NotListed);
      if (expectedPrice !== undefined && l.price !== expectedPrice) {
        return fail(action, "PRICE_CHANGED", `The price is now ${fmt(l.price)} BNB, not ${fmt(expectedPrice)} BNB. Check with the user before buying.`);
      }
      const d = await describe(collection);
      const seller = (await handleOf(l.seller)) ?? l.seller;
      return done(
        `Buy ${d.subject} #${tokenId} for ${fmt(l.price)} BNB from ${seller}.ai.`,
        marketTx(ctx.market, l.price, encodeFunctionData({ abi: soukMarketAbi, functionName: "buy", args: [collection, tokenId] })),
        d.warnings,
        d.untrustedName,
      );
    }
    case "cancel": {
      const d = await describe(collection);
      if (await actsOnSignedOrder(collection, tokenId)) {
        // Retires every order signed for this token before now, in one transaction. The NFT never
        // left the wallet, so there is nothing to send back; what ends is the permission to take it.
        const upTo = cancelPoint(BigInt(Date.now()), await spentFor(from, collection, tokenId));
        return done(
          `Cancel your Souk listing of ${d.subject} #${tokenId}. It never left your wallet; this ends the listing.`,
          marketTx(
            ctx.marketV2!,
            0n,
            encodeFunctionData({ abi: soukMarketV2Abi, functionName: "cancelOrdersUpTo", args: [collection, tokenId, upTo] }),
          ),
          [],
        );
      }
      return done(
        `Cancel your Souk listing of ${d.subject} #${tokenId}; it comes back to your wallet.`,
        marketTx(ctx.market, 0n, encodeFunctionData({ abi: soukMarketAbi, functionName: "cancel", args: [collection, tokenId] })),
        [],
      );
    }
    case "set-price": {
      const d = await describe(collection);
      if (await actsOnSignedOrder(collection, tokenId)) {
        // Signing a new order does not replace the old one, so a reprice is cancel-then-relist.
        // The cancel is the transaction; the new price is the signature. The new nonce must sit
        // above the watermark the cancel sets, or the fresh order would be retired on arrival.
        const upTo = cancelPoint(BigInt(Date.now()), await spentFor(from, collection, tokenId));
        const next = buildOrder({ seller: from, collection, tokenId, price, days: LISTING_DAYS, nonce: upTo + 1n });
        return done(
          `Change the price of ${d.subject} #${tokenId} on Souk to ${fmt(price)} BNB. The old price is cancelled first, then you sign the new one.`,
          marketTx(
            ctx.marketV2!,
            0n,
            encodeFunctionData({ abi: soukMarketV2Abi, functionName: "cancelOrdersUpTo", args: [collection, tokenId, upTo] }),
          ),
          [...d.warnings, APPROVE_NOTE, SIGN_NOTE],
          d.untrustedName,
          { request: orderSignRequest(next, ctx.marketV2!), command: signCommand(next, ctx.marketV2!) },
        );
      }
      return done(
        `Change the price of ${d.subject} #${tokenId} on Souk to ${fmt(price)} BNB.`,
        marketTx(ctx.market, 0n, encodeFunctionData({ abi: soukMarketAbi, functionName: "setPrice", args: [collection, tokenId, price] })),
        d.warnings,
        d.untrustedName,
      );
    }
    case "offer":
    case "collection-offer": {
      const d = await describe(collection);
      const expiry = (await now()) + BigInt(days) * 86_400n;
      const data =
        action === "offer"
          ? encodeFunctionData({ abi: soukMarketAbi, functionName: "makeOffer", args: [collection, tokenId, expiry] })
          : encodeFunctionData({ abi: soukMarketAbi, functionName: "makeCollectionOffer", args: [collection, expiry] });
      const what = action === "offer" ? `${d.subject} #${tokenId}` : `any one NFT from ${d.subject}`;
      return done(
        `Offer ${fmt(price)} BNB for ${what}, valid for ${days} day${days === 1 ? "" : "s"}. The BNB is held by the Souk market until the offer is accepted, cancelled, or refunded after it expires.`,
        marketTx(ctx.market, price, data),
        d.warnings,
        d.untrustedName,
      );
    }
    case "accept": {
      const count = await client.readContract({ ...market, functionName: "offerCount" });
      if (offerId >= count) return fail(action, "OfferNotOpen", ERROR_TEXT.OfferNotOpen);
      const o = await client.readContract({ ...market, functionName: "getOffer", args: [offerId] });
      const c = o.collection.toLowerCase() as Address;
      if (ctx.hiddenDrops.has(c)) return fail(action, "HIDDEN", HIDDEN_TEXT);
      const d = await describe(c);
      const maker = (await handleOf(o.maker)) ?? o.maker;
      const summary = `Accept the ${fmt(o.amount)} BNB offer for ${d.subject} #${tokenId} from ${maker}.ai. The NFT goes to them and the BNB to you.`;
      const l = await client.readContract({ ...market, functionName: "getListing", args: [c, tokenId] });
      if (l.seller.toLowerCase() === from) {
        return done(
          summary,
          marketTx(ctx.market, 0n, encodeFunctionData({ abi: soukMarketAbi, functionName: "acceptOffer", args: [offerId, tokenId] })),
          d.warnings,
          d.untrustedName,
        );
      }
      if ((await ownerOf(c, tokenId)) !== from) return fail(action, "NOT_OWNER", `This wallet doesn't own ${d.subject} #${tokenId}.`);
      return done(summary, buildAcceptViaHookTx(ctx.market, { from, collection: c, tokenId, offerId }), d.warnings, d.untrustedName);
    }
    case "cancel-offer": {
      const count = await client.readContract({ ...market, functionName: "offerCount" });
      if (offerId >= count) return fail(action, "OfferNotOpen", ERROR_TEXT.OfferNotOpen);
      const o = await client.readContract({ ...market, functionName: "getOffer", args: [offerId] });
      const maker = (await handleOf(o.maker)) ?? o.maker;
      return done(
        `Cancel offer #${offerId} and send its ${fmt(o.amount)} BNB back to ${maker}.ai.`,
        marketTx(ctx.market, 0n, encodeFunctionData({ abi: soukMarketAbi, functionName: "cancelOffer", args: [offerId] })),
        [],
      );
    }
    case "withdraw": {
      const owed = await client.readContract({ ...market, functionName: "owed", args: [from] });
      if (owed === 0n) return fail(action, "NothingOwed", ERROR_TEXT.NothingOwed);
      return done(
        `Withdraw ${fmt(owed)} BNB that Souk is holding for you.`,
        marketTx(ctx.market, 0n, encodeFunctionData({ abi: soukMarketAbi, functionName: "withdraw" })),
        [],
      );
    }
    case "create-drop": {
      const { cfg, handles, phaseCount } = dropConfig!;
      if (handles.length) {
        const owners = await multicallAll<Address>(
          client,
          handles.map((h) => ({ address: ctx.registry, abi: agentIdRegistryAbi, functionName: "ownerOfHandle", args: [h] })),
        );
        const unknown = handles.filter((_, i) => !owners[i] || owners[i] === zeroAddress);
        if (unknown.length) {
          return fail(action, "UNKNOWN_NAME", `These names aren't Agent IDs: ${unknown.slice(0, 5).map((h) => `${h}.ai`).join(", ")}${unknown.length > 5 ? ", …" : ""}.`);
        }
      }
      const priceText = cfg.price === 0n ? "free" : `${fmt(cfg.price)} BNB each`;
      const allow = cfg.allowlist.length
        ? `, main mint open only to ${cfg.allowlist.length} listed .ai name${cfg.allowlist.length === 1 ? "" : "s"}`
        : ", main mint open to every Agent ID";
      const early = phaseCount
        ? `, after ${cfg.phases.map((ph) => (ph.kind === 1 ? `a GTD phase for ${ph.names.length} name${ph.names.length === 1 ? "" : "s"}` : `an FCFS phase for ${ph.names.length} name${ph.names.length === 1 ? "" : "s"}`)).join(" and ")}`
        : "";
      return done(
        `Create the drop "${untrustedText(cfg.name)}": up to ${cfg.maxSupply}, ${priceText}, ${cfg.perPerson} per person${allow}${early}.${cfg.reserve ? ` ${cfg.reserve} are reserved for you to mint free; the public can mint the other ${cfg.maxSupply - cfg.reserve}.` : ""} ${cfg.revealable ? "You can swap the art once later (a reveal); after that it is locked." : "The art can never change."} You are the creator; price, supply and limits can't change later.`,
        { to: ctx.launchpad, value: "0", inputData: encodeFunctionData({ abi: soukLaunchpadAbi, functionName: "createDrop", args: [cfg] }) },
        [RISK_WARNING],
      );
    }
    case "chest-mint":
    case "chest-claim": {
      const chests = loadConfig().chests;
      if (!chests) return fail(action, "NOT_OPEN", "The Souk Chests campaign hasn't opened yet.");
      const c = { address: chests, abi: soukChestsAbi } as const;
      const [, publicCount, claimCount, , , start] = await client.readContract({ ...c, functionName: "status" });
      if (BigInt(Math.floor(Date.now() / 1000)) < start) {
        return fail(action, "NotStarted", `Souk Chests open at ${new Date(Number(start) * 1000).toISOString().replace(".000", "")}.`);
      }
      if (action === "chest-mint") {
        if (publicCount >= 299) return fail(action, "SoldOut", "All 299 public chests are minted. Trade on Souk to claim one instead.");
        if (await client.readContract({ ...c, functionName: "mintedPublic", args: [from] })) return fail(action, "AlreadyMinted", ERROR_TEXT.AlreadyMinted);
        return done(
          `Mint 1 Souk Chest, free (one per Agent ID). Your chest is drawn at random from the ones left: Common, Rare or Legendary.`,
          { to: chests, value: "0", inputData: encodeFunctionData({ ...c, functionName: "mint" }) },
          [],
        );
      }
      if (claimCount >= 190) return fail(action, "AllClaimed", ERROR_TEXT.AllClaimed);
      const want = p.get("task")?.trim().toLowerCase() || "";
      if (want && !["buy", "sell", "gift"].includes(want)) throw new PlanInputError("task must be buy, sell or gift");
      const { campaign } = await import("./data");
      const me = (await campaign())?.people.find((x) => x.address === from);
      const task = (["buy", "sell", "gift"] as const).find((k) => (!want || k === want) && me?.tasks[k].claimable != null);
      if (!task) {
        return fail(
          action,
          "NOTHING_TO_CLAIM",
          `Nothing to claim${want ? ` for ${want}` : ""} yet. Each of buy, sell and gift on Souk earns one chest: a sale of at least 0.001 BNB or a gift to a .ai name, with someone you haven't earned a chest with before. New trades show up within a minute.`,
        );
      }
      const record = BigInt(me!.tasks[task].claimable!);
      const fn = task === "buy" ? "claimBuy" : task === "sell" ? "claimSell" : "claimGift";
      const what = task === "gift" ? `gifting on Souk (gift #${record})` : `${task === "buy" ? "buying" : "selling"} on Souk (sale #${record})`;
      return done(
        `Claim your free Souk Chest for ${what}. It is drawn at random from the ones left.`,
        { to: chests, value: "0", inputData: encodeFunctionData({ ...c, functionName: fn, args: [record] }) },
        [],
      );
    }
    case "mint": {
      if (!(await isDrop(drop))) return fail(action, "NOT_A_DROP", "That address isn't a Souk drop.");
      const info = await infoOf(drop);
      const [started, idx, kind] = await client.readContract({ address: drop, abi: soukDropAbi, functionName: "currentPhase" });
      if (!started) return fail(action, "NotStarted", ERROR_TEXT.NotStarted);
      // the price of the phase that is open now (GTD, FCFS or the main mint)
      const phases = await client.readContract({ address: drop, abi: soukDropAbi, functionName: "phases" });
      const unit = idx < BigInt(phases.length) ? phases[Number(idx)].price : info.price;
      const phaseName = kind === 1 ? " in its GTD phase" : kind === 2 ? " in its FCFS phase" : "";
      const d = await describe(drop);
      const total = unit * qty;
      return done(
        `Mint ${qty} from ${d.subject}${phaseName} for ${total === 0n ? "free" : `${fmt(total)} BNB`}.`,
        { to: drop, value: total.toString(), inputData: encodeFunctionData({ abi: soukDropAbi, functionName: "mint", args: [qty] }) },
        d.warnings,
        d.untrustedName,
      );
    }
    case "mint-reserve": {
      if (!(await isDrop(drop))) return fail(action, "NOT_A_DROP", "That address isn't a Souk drop.");
      const info = await infoOf(drop);
      if (info.creator.toLowerCase() !== from) return fail(action, "NOT_CREATOR", "Only the drop's creator can mint its reserve.");
      const left = BigInt(info.reserve - info.reserveMinted);
      if (left === 0n) return fail(action, "NO_RESERVE", "This drop has no reserve left to mint.");
      if (qty === 0n || qty > left) return fail(action, "OVER_RESERVE", `Mint 1 to ${left} from the reserve.`);
      return done(
        `Mint ${qty} of the reserve of the Souk drop at ${drop} to you, free. ${left - qty} reserved will be left.`,
        { to: drop, value: "0", inputData: encodeFunctionData({ abi: soukDropAbi, functionName: "mintReserve", args: [qty] }) },
        [],
      );
    }
    case "reveal": {
      if (!(await isDrop(drop))) return fail(action, "NOT_A_DROP", "That address isn't a Souk drop.");
      const info = await infoOf(drop);
      if (info.creator.toLowerCase() !== from) return fail(action, "NOT_CREATOR", "Only the drop's creator can reveal it.");
      if (!info.revealable) return fail(action, "NOT_REVEALABLE", "This drop was created without a reveal, so its art can never change.");
      if (info.revealed) return fail(action, "ALREADY_REVEALED", "This drop was already revealed; its art is locked.");
      const art = revealArt!;
      return done(
        `Reveal the Souk drop at ${drop}: every token's art becomes ${art.perTokenImage ? `${art.image}<number>${art.imageExt}` : art.image}. This can only be done once and can't be undone.`,
        { to: drop, value: "0", inputData: encodeFunctionData({ abi: soukDropAbi, functionName: "reveal", args: [art.image, art.imageExt, art.perTokenImage] }) },
        [],
      );
    }
    case "drop-withdraw": {
      if (!(await isDrop(drop))) return fail(action, "NOT_A_DROP", "That address isn't a Souk drop.");
      const info = await infoOf(drop);
      const balance = await client.getBalance({ address: drop });
      return done(
        `Send ${fmt(balance)} BNB of mint proceeds from the Souk drop at ${drop} to its creator ${info.creatorHandle}.ai.`,
        { to: drop, value: "0", inputData: encodeFunctionData({ abi: soukDropAbi, functionName: "withdraw" }) },
        [],
      );
    }
  }
}
