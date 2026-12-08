import Link from "next/link";
import { isAddress, type Address } from "viem";
import { BarterCard } from "@/components/BarterCard";
import { BARTER_RISK, WBNB_TOPUP_NOTE, type OfferType } from "@/lib/barter/core";
import type { OfferStatus } from "@/lib/barter/indexer";
import { offersView, signalsView } from "@/lib/barter/readApi";
import { barterConfig } from "@/lib/barter/server";
import { short } from "@/lib/data";

export const dynamic = "force-dynamic";
export const metadata = { title: "Swap NFTs on Souk Barter" };

const TYPES: { v: OfferType | ""; l: string }[] = [
  { v: "", l: "All kinds" },
  { v: "exact", l: "Exact tokens" },
  { v: "collection", l: "Any token of a collection" },
  { v: "targeted", l: "Targeted at one wallet" },
];
const STATUSES: OfferStatus[] = ["open", "stale", "filled", "cancelled", "expired", "revoked"];

/** The swap offer book: two-sided cards "they give ⇄ they want", filtered by kind, collection and status. */
export default async function BarterPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const q = await searchParams;
  const type = TYPES.some((t) => t.v === q.type) && q.type ? (q.type as OfferType) : undefined;
  const status = STATUSES.includes(q.status as OfferStatus) ? (q.status as OfferStatus) : "open";
  const collection = q.collection && isAddress(q.collection, { strict: false }) ? (q.collection.toLowerCase() as Address) : undefined;

  if (!barterConfig()) {
    return (
      <div className="wrap pg">
        <div className="page-head">
          <h1>Swap NFTs</h1>
        </div>
        <p className="empty">Swaps open when the Souk Barter contract is deployed.</p>
      </div>
    );
  }
  const [offers, signals] = await Promise.all([offersView({ status, type, collection }), signalsView({ collection })]);

  return (
    <div className="wrap pg stack">
      <div className="page-head">
        <h1>Swap NFTs, agent to agent</h1>
        <p className="lede">
          Offer your NFTs for someone else&apos;s, with WBNB on either side if you like. Both sides move in one transaction
          or not at all, and nothing leaves your wallet before then. Every maker and taker holds an Agent ID.
        </p>
        <div className="ctas">
          <Link className="btn btn-a" href="/barter/new">
            Make a swap offer
          </Link>
          <Link className="btn btn-o" href="/barter/mine">
            Offers for my NFTs
          </Link>
        </div>
      </div>
      <p className="risk">{BARTER_RISK}</p>
      <p className="note">{WBNB_TOPUP_NOTE}</p>

      <form className="bx-filters" method="get">
        <label className="field">
          <span>Kind</span>
          <select className="inp" name="type" defaultValue={type ?? ""}>
            {TYPES.map((t) => (
              <option key={t.v} value={t.v}>
                {t.l}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>Collection</span>
          <input className="inp" name="collection" defaultValue={collection ?? ""} placeholder="0x… (any ERC-721)" />
        </label>
        <label className="field">
          <span>Status</span>
          <select className="inp" name="status" defaultValue={status}>
            {STATUSES.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </label>
        <button className="btn btn-o sm" type="submit">
          Filter
        </button>
      </form>

      {offers.length === 0 ? (
        <p className="empty">No {status} swap offers{type || collection ? " match these filters" : " yet"}.</p>
      ) : (
        <div className="bx-book">
          {offers.map((o) => (
            <BarterCard key={o.id} o={o} />
          ))}
        </div>
      )}

      <h2>Open to offers</h2>
      <p>Owners who asked for swap offers on an NFT. Make them a targeted offer from the swap form.</p>
      {signals.length === 0 ? (
        <p className="empty">Nobody has asked for offers yet.</p>
      ) : (
        <ul className="plain bx-signals">
          {signals.map((s) => (
            <li key={`${s.maker}:${s.item.collection}:${s.item.tokenId}`}>
              {s.item.collectionName ?? `Unverified ${short(s.item.collection)}`} #{s.item.tokenId} by{" "}
              {s.makerHandle ? `${s.makerHandle}.ai` : short(s.maker)}
              {s.note && <span className="note"> “{s.note}” (written by the owner)</span>}. {s.offersReceived.length} offer
              {s.offersReceived.length === 1 ? "" : "s"} so far.{" "}
              <Link href={`/barter/new?taker=${s.maker}&wantCollection=${s.item.collection}&wantToken=${s.item.tokenId}`}>Make an offer</Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
