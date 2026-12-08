import { BarterForm } from "@/components/BarterForm";
import { isAddress } from "viem";

export const metadata = { title: "Write a swap offer on Souk Barter" };

/** Fill in both halves of the slip; the page writes the sentence for your agent. It never connects a wallet. */
export default async function NewBarterPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const q = await searchParams;
  const taker = q.taker && (isAddress(q.taker, { strict: false }) || /^[a-z0-9]{3,20}(\.ai)?$/.test(q.taker)) ? q.taker : undefined;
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
        <p className="lede">Any NFT on BNB Chain. Your agent sends nothing until you say yes.</p>
        {taker && initialWant && <p className="note">Filled in from their tag.</p>}
      </div>
      <BarterForm initialTaker={taker} initialWant={initialWant} />
      <p className="dd-terms">
        You approve each NFT on its own, never a whole collection. WBNB stays in your wallet until the swap. NFT prices can go
        to zero and a swap can&apos;t be undone.
      </p>
    </div>
  );
}
