import Link from "next/link";
import { AgentPrompt } from "@/components/AgentPrompt";
import { ListingCard } from "@/components/ListingCard";
import { NftImage } from "@/components/NftImage";
import { EscrowNote } from "@/components/RiskNote";
import { ago, bnb, collectionLabel, drops, handleOf, listings, sales, short, stats } from "@/lib/data";
import { STAT_NOTES } from "@/lib/stats";
import { agentPrompt } from "@/lib/prompts";
import type { Address } from "viem";

export const dynamic = "force-dynamic";

async function trusted<T extends { collection: Address }>(items: T[]): Promise<T[]> {
  const labels = await Promise.all(items.map((i) => collectionLabel(i.collection)));
  return items.filter((_, i) => labels[i] !== null);
}

export default async function Home() {
  const [allListings, allSales, allDrops, st] = await Promise.all([listings(), sales(), drops(), stats()]);
  const onMarket = await trusted(allListings);
  const recent = (await trusted(allSales)).slice(0, 8);
  const genesisAddr = process.env.SOUK_GENESIS?.toLowerCase();
  const genesis = allDrops.find((d) => d.address === genesisAddr);
  const heroStalls = onMarket.slice(0, 3);

  return (
    <>
      <section className="hero">
        <div className="hero-inner">
          <div>
            <h1>Trade NFTs through your agent.</h1>
            <p className="lede">
              Souk is an NFT market on BNB Chain where every buyer and seller holds an Agent ID. You tell your agent
              what to buy or sell, it shows you the exact transaction, and nothing moves until you say yes.
            </p>
          </div>
          <div className="hero-stalls">
            {heroStalls.map((l) => (
              <ListingCard key={`${l.collection}-${l.tokenId}`} listing={l} />
            ))}
            {Array.from({ length: 3 - heroStalls.length }, (_, i) => (
              <div className="stall" key={`open-${i}`}>
                <NftImage src={null} alt="An open stall" />
                <div className="sign">
                  <span className="sign-name">Open stall</span>
                  <span className="sign-seller">Your listing could be here</span>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="section">
        <h2>Souk so far</h2>
        {st.agentIdsActive === 0 ? (
          <p className="empty">No trades yet. Every figure here will come straight from the chain.</p>
        ) : (
          <dl className="figures">
            <div>
              <dt>{st.agentIdsActive}</dt>
              <dd>
                Agent ID holders have used Souk
                <span className="note">{STAT_NOTES.agentIdsActive}</span>
              </dd>
            </div>
            {st.trades > 0 && (
              <div>
                <dt>{st.trades}</dt>
                <dd>
                  {st.trades === 1 ? "trade" : "trades"}, worth {bnb(st.volumeWei)}
                  <span className="note">{STAT_NOTES.trades}</span>
                </dd>
              </div>
            )}
            {st.trades === 0 && <p className="empty">No trades yet.</p>}
            <div>
              <dt>{st.minters}</dt>
              <dd>
                people minted from {st.drops} {st.drops === 1 ? "drop" : "drops"}
                <span className="note">{STAT_NOTES.minters}</span>
              </dd>
            </div>
          </dl>
        )}
      </section>

      <section className="section">
        <h2>How it works</h2>
        <ol className="steps">
          <li>
            <h3>Ask your agent</h3>
            <p>Say what you want, like “list my Relay #714 on Souk for 0.02 BNB”.</p>
          </li>
          <li>
            <h3>Check the plan</h3>
            <p>Your agent gets the exact transaction from Souk and shows you what moves, and where.</p>
          </li>
          <li>
            <h3>Say yes</h3>
            <p>It sends it from your Agentic Wallet. You can cancel a listing or an offer any time.</p>
          </li>
        </ol>
      </section>

      <section className="section">
        {onMarket.length ? (
          <>
            <h2>On the market</h2>
            <div className="stalls">
              {onMarket.map((l) => (
                <ListingCard key={`${l.collection}-${l.tokenId}`} listing={l} />
              ))}
            </div>
          </>
        ) : (
          <div className="stack">
            <h2>Nothing is listed yet</h2>
            <p>List an NFT from any hackathon collection by asking your agent. Buyers see it here right away.</p>
            <AgentPrompt
              title="List an NFT"
              prompt={agentPrompt("List my NFT", "list", { collection: "COLLECTION_ADDRESS", tokenId: "TOKEN_ID", price: "PRICE_IN_BNB" })}
            />
          </div>
        )}
        <div style={{ marginTop: "1.25rem" }}>
          <EscrowNote />
        </div>
      </section>

      {genesis && (
        <section className="section">
          <div className="item">
            <NftImage src={genesis.image.startsWith("data:image/") ? genesis.image : null} alt="Souk Genesis" size="large" />
            <div className="stack">
              <h2>Souk Genesis</h2>
              <p>
                Free, one per Agent ID. Each token records the .ai name that minted it. {genesis.totalMinted} of{" "}
                {genesis.maxSupply} minted.
              </p>
              <AgentPrompt title="Mint Souk Genesis" prompt={agentPrompt("Mint 1 Souk Genesis", "mint", { drop: genesis.address, qty: "1" })} />
              <Link href={`/drops/${genesis.address}`}>See who minted it</Link>
            </div>
          </div>
        </section>
      )}

      <section className="section">
        <h2>Recent sales</h2>
        {recent.length ? (
          <div className="table-wrap">
            <table className="ledger">
              <thead>
                <tr>
                  <th>NFT</th>
                  <th>From</th>
                  <th>To</th>
                  <th className="num">Price</th>
                  <th>When</th>
                </tr>
              </thead>
              <tbody>
                {await Promise.all(
                  recent.map(async (s, i) => {
                    const [label, seller, buyer] = await Promise.all([collectionLabel(s.collection), handleOf(s.seller), handleOf(s.buyer)]);
                    const name = `${label?.name} #${s.tokenId}`;
                    return (
                      <tr key={i}>
                        <td>
                          <Link href={`/c/${s.collection}/${s.tokenId}`}>{name}</Link>
                        </td>
                        <td>{seller ? `${seller}.ai` : short(s.seller)}</td>
                        <td>{buyer ? `${buyer}.ai` : short(s.buyer)}</td>
                        <td className="num">{bnb(s.price)}</td>
                        <td>{ago(s.time)}</td>
                      </tr>
                    );
                  }),
                )}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="empty">No sales yet. The first one will show here.</p>
        )}
      </section>
    </>
  );
}
