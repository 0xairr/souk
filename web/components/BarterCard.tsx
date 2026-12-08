import Link from "next/link";
import { formatEther } from "viem";
import { short } from "@/lib/data";
import type { decorate } from "@/lib/barter/readApi";
import { barterPrompt } from "@/lib/barter/docs";
import { NftImage } from "./NftImage";
import { AgentPrompt } from "./AgentPrompt";

export type BarterCardOffer = Awaited<ReturnType<typeof decorate>>;
export type DeedItem = BarterCardOffer["give"][number];

const TYPE_LABEL: Record<string, string> = { exact: "Exact tokens", targeted: "For one wallet", collection: "Any token of a collection" };
/** The ink stamp pressed across the cut: the offer's real status, nothing else. */
const STAMP: Record<string, string> = { open: "Open", stale: "Can't fill", filled: "Swapped", cancelled: "Cancelled", expired: "Expired", revoked: "Revoked" };

export function collName(i: Pick<DeedItem, "collection" | "collectionKind" | "collectionName">) {
  return i.collectionKind === "verified" ? i.collectionName! : i.collectionKind === "drop" ? `Souk drop ${short(i.collection)}` : `Unverified ${short(i.collection)}`;
}
export function itemName(i: DeedItem) {
  return i.isAny ? `Any ${collName(i)}` : `${collName(i)} #${i.tokenId}`;
}

/** One NFT on a half of the slip: a small framed thumb and its name. "Any" items show the word instead of art. */
export function DeedThing({ i }: { i: DeedItem }) {
  return (
    <li className="dd-thing">
      <Link href={i.isAny ? `/c/${i.collection}` : `/c/${i.collection}/${i.tokenId}`}>
        <span className="dd-thumb">
          {i.isAny ? <span className="dd-any">any</span> : <NftImage src={i.collectionKind !== "unverified" ? i.image : null} alt={itemName(i)} />}
        </span>
        <span className="dd-name">
          {i.isAny ? (
            <>
              Any token of <b>{collName(i)}</b>
            </>
          ) : (
            <>
              <b>{collName(i)}</b> #{i.tokenId}
            </>
          )}
        </span>
      </Link>
      {i.collectionKind === "unverified" && <span className="dd-warn">Not checked by Souk</span>}
    </li>
  );
}

function Half({ side, word, items, valueWei, top }: { side: "l" | "r"; word: string; items: DeedItem[]; valueWei: string; top: React.ReactNode }) {
  return (
    <div className={`dd-half dd-${side}`}>
      <div className="dd-top">{top}</div>
      <p className="dd-word">{word}</p>
      <ul className="dd-things">
        {items.map((i, k) => (
          <DeedThing key={k} i={i} />
        ))}
      </ul>
      {BigInt(valueWei) > 0n && (
        <p className="dd-val">
          plus <b>{formatEther(BigInt(valueWei))} WBNB</b>
        </p>
      )}
    </div>
  );
}

const when = (s: string) => {
  const d = new Date(Number(s) * 1000);
  return `${d.getUTCDate()} ${d.toLocaleString("en-GB", { month: "short", timeZone: "UTC" })} ${d.getUTCFullYear()}, ${d.toISOString().slice(11, 16)} UTC`;
};

/**
 * A swap offer drawn as a deed of exchange: one slip cut in two along a jagged line, the maker's half (what they give)
 * and the taker's half (what they want). The halves only fit each other, the way the swap only settles whole.
 */
export function BarterCard({ o, showAccept = true, hero = false }: { o: BarterCardOffer; showAccept?: boolean; hero?: boolean }) {
  const wild = o.want.map((w, i) => (w.isAny ? `FILL_${i + 1}` : w.tokenId!));
  const needsFill = o.want.some((w) => w.isAny);
  const targeted = !/^0x0{40}$/.test(o.taker);
  const done = o.status === "filled" && o.fillerHandle ? `Taken by ${o.fillerHandle}.ai` : null;
  return (
    <article className={`dd${hero ? " dd--hero" : ""}`} id={hero ? undefined : `offer-${o.id}`}>
      <div className="dd-sheet">
        <Half
          side="l"
          word="gives"
          items={o.give}
          valueWei={o.giveValueWei}
          top={
            <>
              <h3 className="dd-no">Swap No. {o.id}</h3>
              <p>by {o.makerHandle ? `${o.makerHandle}.ai` : short(o.maker)}</p>
            </>
          }
        />
        <Half
          side="r"
          word="wants"
          items={o.want}
          valueWei={o.wantValueWei}
          top={
            <>
              <p>{o.types.map((t) => TYPE_LABEL[t]).join(", ")}</p>
              <p>{o.status === "open" || o.status === "stale" ? `Open until ${when(o.expiry)}` : (done ?? `Closed`)}</p>
            </>
          }
        />
        <span className={`dd-stamp is-${o.status}`} aria-label={`Status: ${o.status}`}>
          {STAMP[o.status] ?? o.status}
        </span>
      </div>
      {(targeted || o.invalidReason) && (
        <p className="dd-fine">
          {targeted && <>Only wallet {short(o.taker)} can take this. </>}
          {o.invalidReason && <span className="dd-warn">Can&apos;t fill now: {o.invalidReason}</span>}
        </p>
      )}
      {showAccept && !hero && o.status === "open" && (
        <details className="dd-take">
          <summary className="btn btn-a">Take this swap</summary>
          <AgentPrompt
            prompt={barterPrompt(`Accept swap offer #${o.id}`, "accept-swap", { offerId: o.id, fill: needsFill ? wild.join(",") : "" })}
            fields={o.want.flatMap((w, i) => (w.isAny ? [{ token: `FILL_${i + 1}`, label: `Your ${collName(w)} token #`, hint: "1007", kind: "int" as const }] : []))}
          />
        </details>
      )}
    </article>
  );
}

/** The same slip, unwritten: shown in the hero when the book is empty, never dressed up as a real offer. */
export function BlankDeed() {
  return (
    <article className="dd dd--hero dd--blank" aria-label="A blank swap slip">
      <div className="dd-sheet">
        <div className="dd-half dd-l">
          <div className="dd-top">
            <h3 className="dd-no">Swap No. __</h3>
            <p>by you.ai</p>
          </div>
          <p className="dd-word">gives</p>
          <ul className="dd-things">
            <li className="dd-thing">
              <span className="dd-thumb dd-thumb--empty" />
              <span className="dd-name">An NFT in your wallet</span>
            </li>
          </ul>
        </div>
        <div className="dd-half dd-r">
          <div className="dd-top">
            <p>Any Agent ID holder</p>
          </div>
          <p className="dd-word">wants</p>
          <ul className="dd-things">
            <li className="dd-thing">
              <span className="dd-thumb dd-thumb--empty" />
              <span className="dd-name">Theirs, or any of a collection</span>
            </li>
          </ul>
        </div>
        <span className="dd-stamp is-open">Both or neither</span>
      </div>
    </article>
  );
}
