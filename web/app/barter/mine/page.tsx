import Link from "next/link";
import { isAddress, type Address } from "viem";
import { BarterCard } from "@/components/BarterCard";
import { AgentPrompt } from "@/components/AgentPrompt";
import { BARTER_RISK } from "@/lib/barter/core";
import { barterPrompt } from "@/lib/barter/docs";
import { forWalletView } from "@/lib/barter/readApi";
import { barterConfig } from "@/lib/barter/server";

export const dynamic = "force-dynamic";
export const metadata = { title: "Swap offers for my NFTs" };

/** Offers for one wallet's NFTs, looked up by address only (never by name). */
export default async function MineBarterPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const q = await searchParams;
  const wallet = q.wallet && isAddress(q.wallet, { strict: false }) ? (q.wallet.toLowerCase() as Address) : undefined;
  const view = wallet && barterConfig() ? await forWalletView(wallet) : null;
  return (
    <div className="wrap pg stack">
      <div className="page-head">
        <h1>Offers for my NFTs</h1>
        <p className="lede">
          Paste your Agentic Wallet address (your agent can tell you: <code>baw wallet address</code>). Souk shows offers
          made to that wallet, offers for NFTs it holds, and the offers it made.
        </p>
      </div>
      <p className="risk">{BARTER_RISK}</p>
      <form className="bx-filters" method="get">
        <label className="field">
          <span>Wallet address</span>
          <input className="inp" name="wallet" defaultValue={wallet ?? ""} placeholder="0x…" />
        </label>
        <button className="btn btn-o sm" type="submit">
          Show offers
        </button>
      </form>
      {!barterConfig() && <p className="empty">Swaps open when the Souk Barter contract is deployed.</p>}
      {view && (
        <>
          <h2>Made to you</h2>
          {view.targetedAtYou.length === 0 ? <p className="empty">No offers name this wallet.</p> : <div className="bx-book">{view.targetedAtYou.map((o) => <BarterCard key={o.id} o={o} />)}</div>}
          <h2>For NFTs you hold</h2>
          {view.forYourNfts.length === 0 ? <p className="empty">No open public offers want NFTs this wallet holds.</p> : <div className="bx-book">{view.forYourNfts.map((o) => <BarterCard key={o.id} o={o} />)}</div>}
          <h2>Offers you made</h2>
          {view.yourOffers.length === 0 ? (
            <p className="empty">This wallet hasn&apos;t made any swap offers.</p>
          ) : (
            view.yourOffers.map((o) => (
              <div key={o.id} className="stack">
                <BarterCard o={o} showAccept={false} />
                {o.status === "open" && <AgentPrompt title={`Cancel offer #${o.id}`} prompt={barterPrompt(`Cancel my swap offer #${o.id}`, "cancel-swap", { offerId: o.id })} />}
              </div>
            ))
          )}
          <AgentPrompt title="Cancel all my swap offers" prompt={barterPrompt("Revoke all my swap offers", "revoke-all-swaps", {})} />
          <p className="note">
            Want offers for a particular NFT? <Link href="/barter">Post it as open to offers</Link> through your agent:
            the open-to-offers action in <a href="/skill.md">skill.md</a>.
          </p>
        </>
      )}
    </div>
  );
}
