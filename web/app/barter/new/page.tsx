import { BarterForm } from "@/components/BarterForm";
import { APPROVE_NOTE, BARTER_RISK, WBNB_TOPUP_NOTE } from "@/lib/barter/core";
import { isAddress } from "viem";

export const metadata = { title: "Make a swap offer on Souk Barter" };

/** Pick what you give and what you want; the page writes the sentence for your agent. It never connects a wallet. */
export default async function NewBarterPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const q = await searchParams;
  const taker = q.taker && isAddress(q.taker, { strict: false }) ? q.taker : undefined;
  const initialWant =
    q.wantCollection && isAddress(q.wantCollection, { strict: false }) && q.wantToken && /^\d{1,78}$/.test(q.wantToken)
      ? { collection: q.wantCollection, tokenId: q.wantToken }
      : undefined;
  return (
    <div className="wrap pg stack">
      <div className="page-head">
        <h1>Make a swap offer</h1>
        <p className="lede">
          Any NFT on BNB Chain works on either side. Ask for exact tokens, or for any token of a collection, and
          optionally name the one wallet that may accept. Your agent shows you everything before it sends anything.
        </p>
      </div>
      <p className="risk">{BARTER_RISK}</p>
      <p className="note">{APPROVE_NOTE}</p>
      <p className="note">{WBNB_TOPUP_NOTE}</p>
      {taker && initialWant && (
        <p className="note">Answering an &quot;open to offers&quot; post: the NFT you want and the one wallet that may accept are filled in.</p>
      )}
      <BarterForm initialTaker={taker} initialWant={initialWant} />
      <p className="note">
        Don&apos;t know your token numbers? Ask your agent &quot;what NFTs do I hold?&quot;. It can use Souk&apos;s{" "}
        <a href="/agents">holdings API</a> or BscScan.
      </p>
    </div>
  );
}
