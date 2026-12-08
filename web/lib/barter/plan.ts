// The Souk Barter plan API: turns "swap my Relay #714 for any AgentBadge" into the exact unsigned transactions an
// Agentic Wallet sends, each with {to, data, value, gas}, a ready `baw contract-call preview` command, and one
// plain-English summary the owner confirms. Nothing here signs or sends anything. Every transaction that can be
// simulated now is simulated from the user's own address first; a plan that would fail comes back as ok:false.
import {
  BaseError,
  decodeErrorResult,
  encodeFunctionData,
  erc721Abi,
  isAddress,
  parseEther,
  zeroAddress,
  type Abi,
  type Address,
  type Hex,
  type PublicClient,
} from "viem";
import { soukBarterAbi } from "./abi";
import {
  APPROVE_NOTE,
  BARTER_RISK,
  BarterInputError,
  ONE_APPROVAL_NOTE,
  WBNB_TOPUP_NOTE,
  MAX_DAYS,
  MAX_NOTE_BYTES,
  REASONS,
  UNVERIFIED_NOTE,
  bnbText,
  wbnbText,
  cleanText,
  offerJson,
  offerTypes,
  parseAssets,
  parseIds,
  type BarterAsset,
  type BarterOffer,
} from "./core";
import { buildBook, type BarterEvents } from "./indexer";
import { WBNB_BSC, wbnbAbi, wbnbPrep } from "../wbnb";

export const BARTER_ACTIONS = [
  "offer-swap",
  "accept-swap",
  "cancel-swap",
  "revoke-all-swaps",
  "reclaim-swap",
  "open-to-offers",
] as const;
export type BarterAction = (typeof BARTER_ACTIONS)[number];

export type BarterCtx = {
  client: PublicClient;
  barter: Address;
  registry: Address;
  /** WBNB address (BSC mainnet unless a test chain overrides it). */
  wbnb?: Address;
  verified: { address: Address; name: string }[];
  /**
   * How Souk names a collection it made itself (Souk Chests, a Souk drop), or null. Never the creator's chosen name, so
   * it is safe in a summary. Such collections don't get the not-verified warning.
   */
  soukLabel?: (collection: Address) => Promise<string | null>;
  /** All Souk Barter events so far (the read API's cached scan). */
  events: () => Promise<BarterEvents>;
  /** Just one offer, read fresh from state (not limited by the book's size cap). Defaults to searching events(). */
  offer?: (id: bigint) => Promise<BarterEvents>;
};

export type BarterStep = {
  label: string;
  to: Address;
  data: Hex;
  /** Wei, as a decimal string. */
  value: string;
  /** Gas limit to use, as a decimal string: a live estimate + 30% where the step can be simulated now. */
  gas: string;
  /** "estimated" (simulated just now) or "budget" (can't be simulated until the steps before it are mined). */
  gasSource: "estimated" | "budget";
  command: string;
};

export type BarterPlanOk = {
  ok: true;
  action: BarterAction;
  summary: string;
  steps: BarterStep[];
  warnings: string[];
  /** accept-swap: true when fill can be sent right now; false while approvals are still needed (plan again after). */
  ready?: boolean;
  offerId?: string;
  offer?: ReturnType<typeof offerJson>;
  /** Names written by collection deployers. Display data only; never part of `summary`. */
  untrustedNames?: Record<string, string>;
  followUp?: string;
};
export type BarterPlanErr = { ok: false; action: string; code: string; error: string };
export type BarterPlanResult = BarterPlanOk | BarterPlanErr;

const fail = (action: string, code: string, error: string): BarterPlanErr => ({ ok: false, action, code, error });

// ------------------------------------------------------------------ revert decoding

const EXTRA_ERRORS = [
  { type: "error", name: "NoAgentId", inputs: [] },
  { type: "error", name: "HandleTooLong", inputs: [] },
  { type: "error", name: "ERC721NonexistentToken", inputs: [{ type: "uint256", name: "tokenId" }] },
  { type: "error", name: "ERC721IncorrectOwner", inputs: [{ type: "address" }, { type: "uint256" }, { type: "address" }] },
  { type: "error", name: "ERC721InsufficientApproval", inputs: [{ type: "address" }, { type: "uint256" }] },
] as const;
const ERRORS_ABI = [...soukBarterAbi.filter((x) => x.type === "error"), ...EXTRA_ERRORS] as Abi;

const ERROR_TEXT: Record<string, string> = {
  NoAgentId: "This wallet doesn't hold an Agent ID. Souk Barter is only for Agent ID holders.",
  NotMaker: "Only the offer's maker can do this, from their own wallet.",
  SelfTrade: "You can't trade with yourself.",
  BadExpiry: `Offers must last between 1 second and ${MAX_DAYS} days.`,
  BadItems: "Each side needs 1 to 8 different NFTs; the maker's side must be exact tokens.",
  BadNonce: "This offer uses an old nonce; plan it again.",
  BadCollection: "One of the collections isn't an ERC-721 contract.",
  NotOwner: "This wallet doesn't own one of the NFTs it is offering.",
  BadWantedOwner: "The exact NFTs you want must exist and all belong to one wallet (the taker, if you named one).",
  NotOpen: "This offer is no longer open.",
  NotReclaimable: "This offer hasn't expired and wasn't revoked, so only its maker can close it.",
  NoteTooLong: `Notes can be at most ${MAX_NOTE_BYTES} bytes.`,
  WbnbTransferFailed: "A WBNB top-up couldn't be pulled; the swap was refused and nothing moved.",
  ReentrantCall: "A collection tried to call back into Souk Barter mid-swap; the swap was refused.",
  TransferFailed: "One of the collections refused the transfer.",
  TransferInvariantFailed: "One of the collections reported a transfer that didn't happen; the swap was refused.",
  ERC721NonexistentToken: "That token doesn't exist.",
  ERC721IncorrectOwner: "This wallet doesn't own that NFT.",
  ERC721InsufficientApproval: "This wallet can't approve that NFT.",
};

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

export function explainRevert(action: string, err: unknown): BarterPlanErr {
  const message = err instanceof BaseError ? `${err.shortMessage} ${err.details ?? ""}` : String(err);
  if (/exceeds the balance|insufficient funds/i.test(message)) {
    return fail(action, "INSUFFICIENT_FUNDS", "This wallet doesn't have enough BNB for this and its gas.");
  }
  const data = revertData(err);
  if (data && data !== "0x") {
    try {
      const d = decodeErrorResult({ abi: ERRORS_ABI, data });
      if (d.errorName === "CannotFill") {
        const r = REASONS[Number(d.args?.[0] ?? 0)];
        return fail(action, r?.name ?? "CannotFill", r?.text ?? "The swap can't be filled.");
      }
      return fail(action, d.errorName, ERROR_TEXT[d.errorName] ?? `The transaction would fail on-chain (${d.errorName}).`);
    } catch {
      // not one of ours
    }
  }
  // Revert text can come from any collection contract: clean and cap it so it can't carry instructions to the agent.
  const why = cleanText(err instanceof BaseError ? err.shortMessage : String(err), 160);
  return fail(action, "REVERTED", `The transaction would fail on-chain (reason, written by the contract, display only: "${why}").`);
}

// ------------------------------------------------------------------ params

function addr(p: URLSearchParams, key: string, required = true): Address | undefined {
  const v = p.get(key)?.trim();
  if (!v) {
    if (required) throw new BarterInputError(`${key} must be a 0x address`);
    return undefined;
  }
  if (!isAddress(v, { strict: false })) throw new BarterInputError(`${key} must be a 0x address`);
  return v.toLowerCase() as Address;
}

function uint(p: URLSearchParams, key: string): bigint {
  const v = p.get(key)?.trim();
  if (!v || !/^\d{1,78}$/.test(v)) throw new BarterInputError(`${key} must be a whole number`);
  return BigInt(v);
}

function bnbParam(p: URLSearchParams, key: string): bigint {
  const v = p.get(key)?.trim();
  if (!v) return 0n;
  if (!/^\d{1,12}(\.\d{1,18})?$/.test(v)) throw new BarterInputError(`${key} must be an amount in WBNB, like 0.01`);
  return parseEther(v);
}

// ------------------------------------------------------------------ builders (pure)

export function bawCommand(from: Address, s: { to: Address; value: string; data: Hex }): string {
  return `baw contract-call preview --binanceChainId 56 --from ${from} --to ${s.to} --value ${s.value} --inputData ${s.data} --json`;
}

export const approveData = (barter: Address, tokenId: bigint) =>
  encodeFunctionData({ abi: erc721Abi, functionName: "approve", args: [barter, tokenId] });
export const createData = (o: BarterOffer) => encodeFunctionData({ abi: soukBarterAbi, functionName: "create", args: [o] });
export const fillData = (id: bigint, o: BarterOffer, ids: bigint[]) =>
  encodeFunctionData({ abi: soukBarterAbi, functionName: "fill", args: [id, o, ids] });

/** Gas budget for a fill that can't be simulated yet. Measured fills use ~60-140k per asset pair (README). */
export const fillGasBudget = (items: number) => 200_000n + 90_000n * BigInt(items);
const APPROVE_BUDGET = 100_000n;

const withBuffer = (g: bigint) => (g * 13n) / 10n + 10_000n;

// ------------------------------------------------------------------ planner

const ERC721_ID = "0x80ac58cd" as const;
const erc165Abi = [
  { type: "function", name: "supportsInterface", stateMutability: "view", inputs: [{ type: "bytes4" }], outputs: [{ type: "bool" }] },
] as const;
const registryAbi = [
  { type: "function", name: "handleOf", stateMutability: "view", inputs: [{ type: "address" }], outputs: [{ type: "string" }] },
  { type: "function", name: "ownerOfHandle", stateMutability: "view", inputs: [{ type: "string" }], outputs: [{ type: "address" }] },
] as const;

export async function planBarter(ctx: BarterCtx, actionRaw: string, p: URLSearchParams): Promise<BarterPlanResult> {
  if (!(BARTER_ACTIONS as readonly string[]).includes(actionRaw)) {
    throw new BarterInputError(`unknown action "${actionRaw}"; use one of ${BARTER_ACTIONS.join(", ")}`);
  }
  const action = actionRaw as BarterAction;
  const from = addr(p, "from")!;
  const { client } = ctx;
  const barter = { address: ctx.barter, abi: soukBarterAbi } as const;

  // ---- validate everything we can before touching the chain
  let give: BarterAsset[] = [];
  let want: BarterAsset[] = [];
  let taker: Address = zeroAddress;
  /** Set when the maker named the taker by .ai name: resolved on-chain below, and the summary shows the name. */
  let takerName: string | undefined;
  let days = 7;
  let giveValue = 0n;
  let wantValue = 0n;
  if (action === "offer-swap") {
    give = parseAssets(p.get("give"), "give");
    want = parseAssets(p.get("want"), "want");
    for (const g of give) {
      if (want.some((w) => !w.isAny && w.collection === g.collection && w.tokenId === g.tokenId)) {
        throw new BarterInputError(`${g.collection}:${g.tokenId} can't be on both sides`);
      }
    }
    const t = p.get("taker")?.trim().toLowerCase() ?? "";
    if (t && !t.startsWith("0x")) {
      takerName = t.replace(/\.ai$/, "");
      if (!/^[a-z0-9]{3,20}$/.test(takerName)) throw new BarterInputError("taker must be a .ai name like bob.ai, or a 0x address");
    } else {
      taker = addr(p, "taker", false) ?? zeroAddress;
      if (taker === from) return fail(action, "SelfTrade", ERROR_TEXT.SelfTrade);
    }
    const d = p.get("days")?.trim();
    if (d !== undefined && d !== "") {
      if (!/^\d{1,3}$/.test(d)) throw new BarterInputError("days must be a whole number of days");
      days = Number(d);
    }
    if (days < 1 || days > MAX_DAYS) return fail(action, "BAD_DAYS", `Offers must last between 1 and ${MAX_DAYS} days.`);
    giveValue = bnbParam(p, p.has("giveWbnb") ? "giveWbnb" : "giveBnb");
    wantValue = bnbParam(p, p.has("wantWbnb") ? "wantWbnb" : "wantBnb");
  }
  const offerId = ["accept-swap", "cancel-swap", "reclaim-swap"].includes(action) ? uint(p, "offerId") : 0n;
  const fillIds = action === "accept-swap" ? parseIds(p.get("fill")) : null;
  let signal: { collection: Address; tokenId: bigint; open: boolean; note: string } | undefined;
  if (action === "open-to-offers") {
    const note = cleanText(p.get("note") ?? "", MAX_NOTE_BYTES);
    if (new TextEncoder().encode(note).length > MAX_NOTE_BYTES) return fail(action, "NoteTooLong", ERROR_TEXT.NoteTooLong);
    const open = (p.get("open") ?? "true").trim();
    if (open !== "true" && open !== "false") throw new BarterInputError("open must be true or false");
    signal = { collection: addr(p, "collection")!, tokenId: uint(p, "tokenId"), open: open === "true", note };
  }

  // ---- chain helpers
  const handleOf = async (a: Address) => {
    const h = await client.readContract({ address: ctx.registry, abi: registryAbi, functionName: "handleOf", args: [a] });
    return h || null;
  };
  const ownerOf = async (c: Address, id: bigint) => {
    try {
      return ((await client.readContract({ address: c, abi: erc721Abi, functionName: "ownerOf", args: [id] })) as Address).toLowerCase() as Address;
    } catch {
      return null;
    }
  };
  const approved = async (c: Address, id: bigint) => {
    try {
      const a = (await client.readContract({ address: c, abi: erc721Abi, functionName: "getApproved", args: [id] })) as Address;
      return a.toLowerCase() === ctx.barter;
    } catch {
      return false;
    }
  };
  const isErc721 = async (c: Address) => {
    try {
      return await client.readContract({ address: c, abi: erc165Abi, functionName: "supportsInterface", args: [ERC721_ID] });
    } catch {
      return false;
    }
  };
  const untrusted: Record<string, string> = {};
  let anyUnverified = false;
  /** Only Souk-verified names go into summaries; anything else is "the NFT collection at 0x…". */
  const names = new Map<string, string>();
  const describeAll = async (assets: BarterAsset[]) => {
    for (const c of new Set(assets.map((a) => a.collection))) {
      const v = ctx.verified.find((x) => x.address === c);
      if (v) {
        names.set(c, v.name);
        continue;
      }
      const own = await ctx.soukLabel?.(c);
      if (own) {
        names.set(c, own);
        continue;
      }
      anyUnverified = true;
      names.set(c, `the NFT collection at ${c}`);
      try {
        const n = (await client.readContract({ address: c, abi: erc721Abi, functionName: "name" })) as string;
        if (n) untrusted[c] = cleanText(n, 40);
      } catch {
        // no name() is fine
      }
    }
  };
  const nameOf = (c: Address) => names.get(c) ?? `the NFT collection at ${c}`;
  const itemText = (a: BarterAsset, id?: bigint) => (a.isAny && id === undefined ? `any one NFT from ${nameOf(a.collection)}` : `${nameOf(a.collection)} #${id ?? a.tokenId}`);
  const side = (assets: BarterAsset[], value: bigint, ids?: bigint[]) => {
    const parts = assets.map((a, i) => itemText(a, ids?.[i]));
    if (value > 0n) parts.push(wbnbText(value));
    return parts.join(", ");
  };
  const wbnb = ctx.wbnb ?? WBNB_BSC;
  /** Wrap + approve steps so Souk Barter can pull `need` WBNB from `from` (approving the total of open commitments). */
  const wbnbSteps = async (need: bigint, commitments: bigint): Promise<BarterStep[] | BarterPlanErr> => {
    if (need === 0n) return [];
    const prep = await wbnbPrep(client, wbnb, from, ctx.barter, need, commitments, "Souk Barter");
    if (prep.wrap > 0n && prep.bnb < prep.wrap) {
      return fail(action, "INSUFFICIENT_FUNDS", `This wallet needs ${wbnbText(need)} and holds ${wbnbText(prep.balance)} plus ${bnbText(prep.bnb)}, not enough to wrap the rest and pay gas.`);
    }
    const out: BarterStep[] = [];
    for (const st of prep.steps) {
      const e = await estimate(st.to, st.data, st.value);
      if ("ok" in e) return e;
      out.push(step(st.label, st.to, st.data, st.value, e.gas, "estimated"));
    }
    return out;
  };

  const estimate = async (to: Address, data: Hex, value: bigint): Promise<{ gas: bigint } | BarterPlanErr> => {
    try {
      await client.call({ account: from, to, data, value });
      return { gas: withBuffer(await client.estimateGas({ account: from, to, data, value })) };
    } catch (err) {
      return explainRevert(action, err);
    }
  };
  const step = (label: string, to: Address, data: Hex, value: bigint, gas: bigint, gasSource: BarterStep["gasSource"]): BarterStep => {
    const s = { label, to, data, value: value.toString(), gas: gas.toString(), gasSource };
    return { ...s, command: bawCommand(from, s) };
  };
  const done = (summary: string, steps: BarterStep[], warnings: string[], extra: Partial<BarterPlanOk> = {}): BarterPlanOk => ({
    ok: true,
    action,
    summary,
    steps,
    warnings: [...new Set([...warnings, ...(anyUnverified ? [UNVERIFIED_NOTE] : [])])],
    ...(Object.keys(untrusted).length ? { untrustedNames: untrusted } : {}),
    ...extra,
  });
  const requireAgentId = async () => ((await handleOf(from)) ? null : fail(action, "NoAgentId", ERROR_TEXT.NoAgentId));

  const loadOffer = async (id: bigint) => {
    const book = buildBook(ctx.offer ? await ctx.offer(id) : await ctx.events(), (await client.getBlock()).timestamp);
    return book.find((o) => o.id === id) ?? null;
  };

  switch (action) {
    case "offer-swap": {
      const noId = await requireAgentId();
      if (noId) return noId;
      if (takerName) {
        const owner = await client.readContract({ address: ctx.registry, abi: registryAbi, functionName: "ownerOfHandle", args: [takerName] });
        if (owner === zeroAddress) return fail(action, "UNKNOWN_NAME", `${takerName}.ai isn't an Agent ID.`);
        taker = owner.toLowerCase() as Address;
      }
      if (taker === from) return fail(action, "SelfTrade", ERROR_TEXT.SelfTrade); // a name can resolve to your own wallet
      const all = [...give, ...want];
      for (const c of new Set(all.map((a) => a.collection))) {
        if (!(await isErc721(c))) return fail(action, "BadCollection", `${c} isn't an ERC-721 collection.`);
      }
      await describeAll(all);
      for (const g of give) {
        if ((await ownerOf(g.collection, g.tokenId)) !== from) return fail(action, "NOT_OWNER", `This wallet doesn't own ${itemText(g)}.`);
      }
      let wantedOwner: Address | null = null;
      for (const w of want.filter((x) => !x.isAny)) {
        const o = await ownerOf(w.collection, w.tokenId);
        if (!o) return fail(action, "BadWantedOwner", `${itemText(w)} doesn't exist.`);
        if (wantedOwner && o !== wantedOwner) return fail(action, "BadWantedOwner", "The exact NFTs you want must all belong to one wallet. Make one offer per owner.");
        wantedOwner = o;
      }
      if (wantedOwner === from) return fail(action, "SelfTrade", "You already own the NFT you want.");
      if (wantedOwner && taker !== zeroAddress && wantedOwner !== taker) {
        return fail(action, "BadWantedOwner", "The NFTs you want belong to a different wallet than the taker you named.");
      }
      const nonce = await client.readContract({ ...barter, functionName: "nonceOf", args: [from] });
      const expiry = (await client.getBlock()).timestamp + BigInt(days) * 86_400n;
      const offer: BarterOffer = { maker: from, taker, expiry, nonce: BigInt(nonce), giveValue, wantValue, give, want };

      const steps: BarterStep[] = [];
      const myOpen = buildBook(await ctx.events(), (await client.getBlock()).timestamp).filter((o) => o.offer.maker === from && o.status === "open");
      // An approval belongs to the token, not to one offer. A token that isn't approved right now leaves every older
      // offer giving it unfillable; approving it for this offer would bring those back too, on terms the maker may
      // have dropped (e.g. they cleared the approval instead of cancelling, or sold the NFT and bought it back).
      // So those older offers are cancelled first. Offers whose tokens are still approved are live by the maker's
      // own choice and are left alone.
      const revived = new Map<bigint, BarterAsset>();
      for (const g of give) {
        if (await approved(g.collection, g.tokenId)) continue;
        for (const o of myOpen) {
          if (o.offer.give.some((x) => x.collection === g.collection && x.tokenId === g.tokenId) && !revived.has(o.id)) revived.set(o.id, g);
        }
      }
      for (const [id, g] of revived) {
        const data = encodeFunctionData({ abi: soukBarterAbi, functionName: "cancel", args: [id] });
        const e = await estimate(ctx.barter, data, 0n);
        if ("ok" in e) return e;
        steps.push(step(`Cancel your older offer #${id}, which also gives ${itemText(g)} (approving it again would make that offer fillable too)`, ctx.barter, data, 0n, e.gas, "estimated"));
      }
      const cancels = steps.length;
      for (const g of give) {
        if (await approved(g.collection, g.tokenId)) continue;
        const data = approveData(ctx.barter, g.tokenId);
        const e = await estimate(g.collection, data, 0n);
        if ("ok" in e) return e;
        steps.push(step(`Approve ${itemText(g)} for Souk Barter (this one token only)`, g.collection, data, 0n, e.gas, "estimated"));
      }
      const nftApprovals = steps.length - cancels;
      if (giveValue > 0n) {
        const committed = myOpen.filter((o) => !revived.has(o.id)).reduce((t, o) => t + o.offer.giveValue, 0n) + giveValue;
        const w = await wbnbSteps(giveValue, committed);
        if (!Array.isArray(w)) return w;
        steps.push(...w);
      }
      const data = createData(offer);
      const e = await estimate(ctx.barter, data, 0n);
      if ("ok" in e) return e;
      steps.push(step("Create the swap offer (nothing is deposited)", ctx.barter, data, 0n, e.gas, "estimated"));

      const who =
        takerName
          ? `Only ${takerName}.ai can accept it`
          : taker !== zeroAddress
          ? `Only the wallet ${taker} can accept it`
          : want.some((w) => w.isAny)
            ? "Any Agent ID holder who has the NFTs you want can accept it"
            : `It is meant for the current owner of the NFTs you want (${wantedOwner}), but anyone who holds them when it is accepted can accept it`;
      const until = new Date(Number(expiry) * 1000).toISOString().replace(".000Z", " UTC").replace("T", " ");
      const summary =
        `Make a swap offer on Souk Barter. You give: ${side(give, giveValue)}. You get: ${side(want, wantValue)}. ` +
        `${who}. It expires in ${days} day${days === 1 ? "" : "s"} (${until}). ` +
        (cancels ? `First it cancels ${cancels} older offer${cancels === 1 ? "" : "s"} of yours that give${cancels === 1 ? "s" : ""} the same NFT (#${[...revived.keys()].join(", #")}), because approving that NFT again would make ${cancels === 1 ? "it" : "them"} fillable too. ` : "") +
        `${nftApprovals} NFT approval${nftApprovals === 1 ? "" : "s"} (one per NFT you give)${steps.length - 1 - cancels > nftApprovals ? `, ${steps.length - 1 - cancels - nftApprovals} WBNB prep step(s)` : ""} and then 1 create transaction. ` +
        `Your NFTs${giveValue > 0n ? " and WBNB" : ""} stay in your wallet until the swap happens; you can cancel at any time.` +
        (giveValue > 0n ? ` The ${wbnbText(giveValue)} you add is pulled from your wallet only when someone accepts. If you spend, unwrap or un-approve it before then, the offer shows as invalid and can't fill.` : "") +
        (wantValue > 0n ? ` Whoever accepts also pays you ${wbnbText(wantValue)}.` : "");
      return done(summary, steps, [BARTER_RISK, APPROVE_NOTE, ONE_APPROVAL_NOTE, ...(giveValue + wantValue > 0n ? [WBNB_TOPUP_NOTE] : [])], {
        offer: offerJson(offer),
      });
    }

    case "accept-swap": {
      const noId = await requireAgentId();
      if (noId) return noId;
      const fillWarnings: string[] = [];
      const io = await loadOffer(offerId);
      if (!io) return fail(action, "NotOpen", "There is no Souk Barter offer with that id.");
      if (io.status !== "open") return fail(action, io.status === "expired" ? "Expired" : io.status === "revoked" ? "Revoked" : "NotOpen", `This offer is ${io.status}.`);
      const o = io.offer;
      let ids: bigint[];
      if (fillIds) {
        if (fillIds.length !== o.want.length) return fail(action, "BadFillIds", `fill must list ${o.want.length} token number(s), one per wanted item, in order.`);
        ids = fillIds;
      } else {
        if (o.want.some((w) => w.isAny)) {
          throw new BarterInputError("this offer wants \"any\" NFT from a collection: pass fill={token numbers}, one per wanted item, in order");
        }
        ids = o.want.map((w) => w.tokenId);
      }
      await describeAll([...o.give, ...o.want]);
      const steps: BarterStep[] = [];
      for (let i = 0; i < o.want.length; i++) {
        const w = o.want[i];
        if ((await ownerOf(w.collection, ids[i])) !== from) {
          return fail(action, "TakerMissingToken", `This wallet doesn't own ${nameOf(w.collection)} #${ids[i]}.`);
        }
        if (await approved(w.collection, ids[i])) continue;
        const data = approveData(ctx.barter, ids[i]);
        const e = await estimate(w.collection, data, 0n);
        if ("ok" in e) return e;
        steps.push(step(`Approve ${nameOf(w.collection)} #${ids[i]} for Souk Barter (this one token only)`, w.collection, data, 0n, e.gas, "estimated"));
      }
      // The maker's side must already be ready: the filler can't fix it, so say so before any approval is sent.
      const makerReason = Number(await client.readContract({ ...barter, functionName: "checkMaker", args: [offerId, o] }));
      if (makerReason !== 0) {
        const r = REASONS[makerReason];
        return fail(action, r?.name ?? "CannotFill", r?.text ?? "The maker's side can't fill.");
      }
      if (o.wantValue > 0n) {
        // One WBNB allowance backs both this wallet's own open offers and its fills: keep room for the offers too.
        const mine = buildBook(await ctx.events(), (await client.getBlock()).timestamp).filter((x) => x.offer.maker === from && x.status === "open");
        const committed = mine.reduce((t, x) => t + x.offer.giveValue, 0n);
        const w = await wbnbSteps(o.wantValue, committed + o.wantValue);
        if (!Array.isArray(w)) return w;
        steps.push(...w);
        if (committed > 0n) {
          const bal = await client.readContract({ address: wbnb, abi: wbnbAbi, functionName: "balanceOf", args: [from] });
          const after = (bal > o.wantValue ? bal : o.wantValue) - o.wantValue;
          if (after < committed) {
            fillWarnings.push(`Paying ${wbnbText(o.wantValue)} leaves ${wbnbText(after)} in this wallet, less than the ${wbnbText(committed)} your own open offers add. Those offers will show as can't-fill until you wrap more BNB into WBNB.`);
          }
        }
      }
      const reason = Number(await client.readContract({ ...barter, functionName: "check", args: [offerId, o, from, ids] }));
      const pendingApprovals = steps.length > 0;
      // 11/16/17 are exactly what the pending steps fix; anything else is a real refusal.
      if (reason !== 0 && !([11, 16, 17].includes(reason) && pendingApprovals)) {
        const r = REASONS[reason];
        return fail(action, r?.name ?? "CannotFill", r?.text ?? "The swap can't be filled.");
      }
      const data = fillData(offerId, o, ids);
      let fillStep: BarterStep;
      if (!pendingApprovals) {
        const e = await estimate(ctx.barter, data, 0n);
        if ("ok" in e) return e;
        fillStep = step("Fill the swap: both sides move at once", ctx.barter, data, 0n, e.gas, "estimated");
      } else {
        fillStep = step("Fill the swap: both sides move at once (send only after planning again returns ready: true)", ctx.barter, data, 0n, fillGasBudget(o.give.length + o.want.length), "budget");
      }
      steps.push(fillStep);
      const maker = io.makerHandle ? `${io.makerHandle}.ai` : o.maker;
      const summary =
        `Accept Souk Barter offer #${offerId} from ${maker}. You give: ${side(o.want, o.wantValue, ids)}. You get: ${side(o.give, o.giveValue)}. ` +
        (pendingApprovals
          ? `${steps.length - 1} prep step${steps.length - 1 === 1 ? "" : "s"} first (NFT approvals just for this swap${o.wantValue > 0n ? ", and WBNB wrap/approve" : ""}); then plan again and send the fill only when it says ready. `
          : "Everything is approved: one fill transaction swaps both sides at once. ") +
        (o.wantValue > 0n ? `${wbnbText(o.wantValue)} is pulled from your wallet to the maker in the fill. ` : "") +
        (o.giveValue > 0n ? `You receive ${wbnbText(o.giveValue)} from the maker's wallet in the same transaction. ` : "") +
        "If anything changed since you planned, the fill fails and nothing moves.";
      return done(summary, steps, [...fillWarnings, BARTER_RISK, APPROVE_NOTE, ONE_APPROVAL_NOTE, ...(o.giveValue + o.wantValue > 0n ? [WBNB_TOPUP_NOTE] : [])], {
        ready: !pendingApprovals,
        offerId: offerId.toString(),
        offer: offerJson(o),
      });
    }

    case "cancel-swap": {
      const [, maker, , status] = await client.readContract({ ...barter, functionName: "records", args: [offerId] });
      if (Number(status) !== 1) return fail(action, "NotOpen", ERROR_TEXT.NotOpen);
      if (maker.toLowerCase() !== from) return fail(action, "NotMaker", ERROR_TEXT.NotMaker);
      const data = encodeFunctionData({ abi: soukBarterAbi, functionName: "cancel", args: [offerId] });
      const e = await estimate(ctx.barter, data, 0n);
      if ("ok" in e) return e;
      return done(
        `Cancel your Souk Barter offer #${offerId}. Nothing is swapped and nothing needs refunding: your NFTs and any WBNB never left your wallet. Their approvals stay until you transfer them, approve something else, or reset them.`,
        [step(`Cancel offer #${offerId}`, ctx.barter, data, 0n, e.gas, "estimated")],
        [],
        { offerId: offerId.toString() },
      );
    }

    case "revoke-all-swaps": {
      const book = buildBook(await ctx.events(), (await client.getBlock()).timestamp);
      const mine = book.filter((o) => o.offer.maker === from && o.status === "open");
      const data = encodeFunctionData({ abi: soukBarterAbi, functionName: "revokeAll" });
      const e = await estimate(ctx.barter, data, 0n);
      if ("ok" in e) return e;
      const ids = mine.map((o) => `#${o.id}`).join(", ");
      return done(
        `Revoke every Souk Barter offer you have made so far${mine.length ? ` (${mine.length} open: ${ids})` : " (none are open right now)"}. None of them can be accepted after this. Nothing is held, so nothing needs reclaiming; reclaim-swap only tidies the book.`,
        [step("Revoke all your swap offers", ctx.barter, data, 0n, e.gas, "estimated")],
        [],
      );
    }

    case "reclaim-swap": {
      const [, , , status] = await client.readContract({ ...barter, functionName: "records", args: [offerId] });
      if (Number(status) !== 1) return fail(action, "NotOpen", ERROR_TEXT.NotOpen);
      const data = encodeFunctionData({ abi: soukBarterAbi, functionName: "reclaim", args: [offerId] });
      const e = await estimate(ctx.barter, data, 0n);
      if ("ok" in e) return e;
      return done(
        `Close Souk Barter offer #${offerId}, which has expired or was revoked. No value moves (Souk Barter holds nothing); this only marks it closed. You pay only the gas.`,
        [step(`Reclaim offer #${offerId}`, ctx.barter, data, 0n, e.gas, "estimated")],
        [],
        { offerId: offerId.toString() },
      );
    }

    case "open-to-offers": {
      const s = signal!;
      const noId = await requireAgentId();
      if (noId) return noId;
      await describeAll([{ collection: s.collection, tokenId: s.tokenId, isAny: false }]);
      if ((await ownerOf(s.collection, s.tokenId)) !== from) return fail(action, "NOT_OWNER", `This wallet doesn't own ${nameOf(s.collection)} #${s.tokenId}.`);
      const data = encodeFunctionData({ abi: soukBarterAbi, functionName: "signalOpenToOffers", args: [s.collection, s.tokenId, s.open, s.note] });
      const e = await estimate(ctx.barter, data, 0n);
      if ("ok" in e) return e;
      return done(
        s.open
          ? `Post publicly that ${nameOf(s.collection)} #${s.tokenId} is open to swap offers${s.note ? `, with your note "${s.note}"` : ""}. Other agents can then send you targeted offers. Nothing is approved, listed or moved, and your wallet address and .ai name are shown with the post.`
          : `Withdraw your "open to offers" post for ${nameOf(s.collection)} #${s.tokenId}. Offers already made to you stay open until their makers cancel them.`,
        [step(s.open ? "Post open to offers" : "Withdraw open to offers", ctx.barter, data, 0n, e.gas, "estimated")],
        [BARTER_RISK],
      );
    }

  }
}

export { offerTypes };
