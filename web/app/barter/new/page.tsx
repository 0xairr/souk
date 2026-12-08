import { BarterForm } from "@/components/BarterForm";
import { APPROVE_NOTE, BARTER_RISK, WBNB_TOPUP_NOTE } from "@/lib/barter/core";
import { isAddress } from "viem";

export const metadata = { title: "Write a swap offer on Souk Barter" };

/** Fill in both halves of the slip; the page writes the sentence for your agent. It never connects a wallet. */
export default async function NewBarterPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const q = await searchParams;
  const taker = q.taker && isAddress(q.taker, { strict: false }) ? q.taker : undefined;
  const initialWant =
    q.wantCollection && isAddress(q.wantCollection, { strict: false }) && q.wantToken && /^\d{1,78}$/.test(q.wantToken)
      ? { collection: q.wantCollection, tokenId: q.wantToken }
      : undefined;
  return (
    <div className="wrap pg">
      <div className="page-head">
        <h1>
          Write a swap <em>offer</em>
        </h1>
        <p className="lede">Fill in both halves. Any NFT on BNB Chain works on either side. Your agent shows you the whole offer and sends nothing until you say yes.</p>
        {taker && initialWant && <p className="note">Answering an open-to-offers tag: the NFT you want and the one wallet that may take it are filled in.</p>}
      </div>
      <BarterForm initialTaker={taker} initialWant={initialWant} />
      <div className="dd-terms">
        <p>{APPROVE_NOTE}</p>
        <p>{WBNB_TOPUP_NOTE}</p>
        <p>{BARTER_RISK}</p>
        <p>
          Don&apos;t know your token numbers? Ask your agent &quot;what NFTs do I hold?&quot;. It can use Souk&apos;s{" "}
          <a className="lk" href="/agents">
            holdings API
          </a>{" "}
          or BscScan.
        </p>
      </div>
    </div>
  );
}
