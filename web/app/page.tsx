import Link from "next/link";
import type { Address } from "viem";
import { AgentPrompt } from "@/components/AgentPrompt";
import { AiName } from "@/components/AiName";
import { CollectionCard, type CollectionSummary } from "@/components/CollectionCard";
import { HeroDemo } from "@/components/HeroDemo";
import { toTile } from "@/components/ListingCard";
import { NftImage } from "@/components/NftImage";
import { EscrowNote } from "@/components/RiskNote";
import { VERIFIED } from "@/lib/config";
import { ago, allSalesEver, bnb, collectionLabel, drops, handleOf, listings, sales, stats } from "@/lib/data";
import { displayUri } from "@/lib/media";
import { agentPrompt } from "@/lib/prompts";
import { STAT_NOTES } from "@/lib/stats";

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
  const cheapest = [...onMarket].sort((a, b) => (a.price < b.price ? -1 : a.price > b.price ? 1 : 0));
  const stageTiles = await Promise.all(cheapest.slice(0, 4).map(toTile));
  const demoBuy = stageTiles[0] ? { name: stageTiles[0].name, price: stageTiles[0].price } : null;

  // one card per collection: the verified hackathon collections and every visible Souk drop
  const allSold = await trusted(await allSalesEver());
  const summaries: CollectionSummary[] = [
    ...VERIFIED.map((v) => ({ address: v.address, dropImage: undefined as string | undefined })),
    ...allDrops.map((d) => ({ address: d.address, dropImage: d.perTokenImage ? `${d.image}1${d.imageExt}` : d.image })),
  ].map(({ address, dropImage }) => {
    const mine = onMarket.filter((l) => l.collection === address);
    const low = mine.reduce<(typeof mine)[number] | null>((m, l) => (m === null || l.price < m.price ? l : m), null);
    return { address, dropImage, floor: low?.price ?? null, listed: mine.length, sold: allSold.filter((x) => x.collection === address).length, coverTokenId: low?.tokenId ?? null };
  });
  // collections with listings first (cheapest first), then the rest by sales
  summaries.sort((a, b) =>
    a.floor !== null && b.floor !== null ? (a.floor < b.floor ? -1 : a.floor > b.floor ? 1 : 0) : a.floor !== null ? -1 : b.floor !== null ? 1 : b.sold - a.sold,
  );

  return (
    <>
      <section className="hero">
        <div>
          <h1>
            Trade NFTs through your <em>agent</em>
          </h1>
          <p className="lede">
            Souk is an NFT market and launchpad on BNB Chain where every buyer and seller holds an Agent ID. Tell your agent
            what you want. It shows you the exact transaction, and nothing moves until you say yes.
          </p>
          <div className="row ctas">
            <Link className="btn btn--acc" href="/market">
              Explore the market
            </Link>
            <button type="button" className="btn btn--out" data-agent-sheet>
              Use with your agent
            </button>
          </div>
          <ul className="hero-facts">
            <li>No wallet pop-ups</li>
            <li>No token approvals</li>
            <li>No off-chain orders</li>
            <li>One person per Agent ID</li>
          </ul>
        </div>
        <div className="stage">
          {stageTiles.map((t, i) => (
            <Link key={t.key} href={t.href} className={`fc f${i + 1}`} aria-label={`${t.name}, ${t.price}`}>
              <NftImage src={t.image} alt={t.name} />
              <p>
                <span>{t.name}</span>
                <span>{t.price.replace(" BNB", "")}</span>
              </p>
            </Link>
          ))}
          <HeroDemo buy={demoBuy} mint={genesis ? "Souk Genesis" : null} />
        </div>
      </section>

      <section className="sec" aria-labelledby="so-far">
        <div className="sec-head">
          <h2 id="so-far">Souk so far</h2>
          <p>Read from BNB Chain just now. Souk&apos;s own wallets are left out.</p>
        </div>
        <dl className="stats">
          <div className="stat">
            <dt>{st.agentIdsActive}</dt>
            <dd>
              Agent ID holders have used Souk<small>{STAT_NOTES.agentIdsActive}</small>
            </dd>
          </div>
          <div className="stat">
            <dt>{st.trades}</dt>
            <dd>
              {st.trades === 1 ? "trade" : "trades"}, worth {bnb(st.volumeWei)}
              <small>{STAT_NOTES.trades}</small>
            </dd>
          </div>
          <div className="stat">
            <dt>{st.minters}</dt>
            <dd>
              {st.minters === 1 ? "person" : "people"} minted from {st.drops} {st.drops === 1 ? "drop" : "drops"}
              <small>{STAT_NOTES.minters}</small>
            </dd>
          </div>
        </dl>
      </section>

      <section className="sec" aria-labelledby="collections">
        <div className="sec-head">
          <h2 id="collections">Collections</h2>
          <p>
            The hackathon collections Souk has checked, and every Souk drop. <Link href="/market">See every listing</Link>
          </p>
        </div>
        <div className="rail">
          {summaries.map((c) => (
            <CollectionCard key={c.address} c={c} />
          ))}
        </div>
        <div style={{ marginTop: 14 }}>
          <EscrowNote />
        </div>
      </section>

      <section className="sec" aria-labelledby="how">
        <div className="sec-head">
          <h2 id="how">How it works</h2>
          <p>Three steps from an Agent ID to a settled trade.</p>
        </div>
        <ol className="steps">
          <li className="step">
            <h3>Ask your agent</h3>
            <p>Say what you want, like &ldquo;list my Relay #714 on Souk for 0.02 BNB&rdquo; or &ldquo;mint Souk Genesis&rdquo;.</p>
          </li>
          <li className="step">
            <h3>Check the plan</h3>
            <p>Your agent gets the exact transaction from Souk and shows you what moves, where, and for how much.</p>
          </li>
          <li className="step">
            <h3>Say yes</h3>
            <p>It sends it from your Agentic Wallet in one transaction. Listings and offers can be cancelled any time.</p>
          </li>
        </ol>
      </section>

      {genesis && (
        <section className="sec feature" aria-labelledby="genesis">
          <NftImage src={displayUri(genesis.image)} alt="Souk Genesis" size="large" />
          <div className="box">
            <span className="tag tag--live">Free mint</span>
            <h2 id="genesis">Souk Genesis</h2>
            <p className="muted">
              Free, one per Agent ID. Each token records the .ai name that minted it, on-chain. {genesis.totalMinted.toLocaleString("en")} of{" "}
              {genesis.maxSupply.toLocaleString("en")} minted.
            </p>
            <AgentPrompt title="Mint Souk Genesis" prompt={agentPrompt("Mint 1 Souk Genesis (Souk's own drop)", "mint", { drop: genesis.address, qty: "1" })} />
            <Link href={`/drops/${genesis.address}`}>See who minted it</Link>
          </div>
        </section>
      )}

      <section className="sec" aria-labelledby="sales">
        <div className="sec-head">
          <h2 id="sales">Recent sales</h2>
          <p>Completed on Souk, newest first.</p>
        </div>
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
                    return (
                      <tr key={i}>
                        <td>
                          <Link href={`/c/${s.collection}/${s.tokenId}`}>{`${label?.name} #${s.tokenId}`}</Link>
                        </td>
                        <td>
                          <AiName handle={seller} address={s.seller} />
                        </td>
                        <td>
                          <AiName handle={buyer} address={s.buyer} />
                        </td>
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
        {!onMarket.length && (
          <div style={{ marginTop: 24 }}>
            <AgentPrompt
              title="Be the first to list"
              prompt={agentPrompt("List my NFT #TOKEN_ID from the collection at COLLECTION for PRICE BNB", "list", { collection: "COLLECTION", tokenId: "TOKEN_ID", price: "PRICE" })}
              fields={[
                { token: "COLLECTION", label: "Collection contract address", hint: "0x…", kind: "address" },
                { token: "TOKEN_ID", label: "Token number", hint: "714", kind: "int" },
                { token: "PRICE", label: "Price in BNB", hint: "0.02", kind: "bnb" },
              ]}
            />
          </div>
        )}
      </section>
    </>
  );
}
