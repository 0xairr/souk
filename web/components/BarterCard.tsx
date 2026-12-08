import Link from "next/link";
import { short } from "@/lib/data";
import type { decorate } from "@/lib/barter/readApi";
import { barterPrompt } from "@/lib/barter/docs";
import { NftImage } from "./NftImage";
import { AgentPrompt } from "./AgentPrompt";
import { formatEther } from "viem";

export type BarterCardOffer = Awaited<ReturnType<typeof decorate>>;
type Item = BarterCardOffer["give"][number];

const TYPE_LABEL: Record<string, string> = { exact: "Exact", targeted: "Targeted", collection: "Collection-wide" };

function itemName(i: Item) {
  const coll = i.collectionKind === "verified" ? i.collectionName! : i.collectionKind === "drop" ? `Souk drop ${short(i.collection)}` : `Unverified ${short(i.collection)}`;
  return i.isAny ? `Any ${coll}` : `${coll} #${i.tokenId}`;
}

function Side({ title, items, valueWei }: { title: string; items: Item[]; valueWei: string }) {
  return (
    <div className="bx-side">
      <h3>{title}</h3>
      <ul className="bx-items">
        {items.map((i, k) => (
          <li key={k}>
            <Link href={i.isAny ? `/c/${i.collection}` : `/c/${i.collection}/${i.tokenId}`}>
              <span className="bx-art">
                {i.isAny ? <span className="bx-any">Any</span> : <NftImage src={i.collectionKind !== "unverified" ? i.image : null} alt={itemName(i)} />}
              </span>
              <span>{itemName(i)}</span>
            </Link>
            {i.collectionKind === "unverified" && <span className="bx-warn">Not checked by Souk</span>}
          </li>
        ))}
        {BigInt(valueWei) > 0n && <li className="bx-val">+ {formatEther(BigInt(valueWei))} WBNB</li>}
      </ul>
    </div>
  );
}

/** A two-sided swap card: what the maker gives and what they want, with the sentence to accept it. */
export function BarterCard({ o, showAccept = true }: { o: BarterCardOffer; showAccept?: boolean }) {
  const wild = o.want.map((w, i) => (w.isAny ? `FILL_${i + 1}` : w.tokenId!));
  const needsFill = o.want.some((w) => w.isAny);
  const expires = new Date(Number(o.expiry) * 1000).toISOString().slice(0, 16).replace("T", " ");
  const targeted = !/^0x0{40}$/.test(o.taker);
  return (
    <article className="bx">
      <header className="bx-head">
        <h3>
          Offer {o.id} by {o.makerHandle ? `${o.makerHandle}.ai` : short(o.maker)}
        </h3>
        <p className="note">
          {o.types.map((t) => TYPE_LABEL[t]).join(", ")}. Status {o.status}. Expires {expires} UTC.
          {targeted && <> Only wallet {short(o.taker)} can accept.</>}
        </p>
        {o.invalidReason && <p className="bx-warn">Can&apos;t fill now: {o.invalidReason}</p>}
      </header>
      <div className="bx-sides">
        <Side title="They give" items={o.give} valueWei={o.giveValueWei} />
        <span className="bx-for">for</span>
        <Side title="They want" items={o.want} valueWei={o.wantValueWei} />
      </div>
      {showAccept && o.status === "open" && (
        <AgentPrompt
          title={`Accept offer ${o.id}`}
          prompt={barterPrompt(`Accept swap offer #${o.id}`, "accept-swap", { offerId: o.id, fill: needsFill ? wild.join(",") : "" })}
          fields={o.want.flatMap((w, i) => (w.isAny ? [{ token: `FILL_${i + 1}`, label: `Your ${itemName(w).replace(/^Any /, "")} token #`, hint: "1007", kind: "int" as const }] : []))}
        />
      )}
    </article>
  );
}
