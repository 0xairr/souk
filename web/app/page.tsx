import Link from "next/link";
import { AgentPrompt } from "@/components/AgentPrompt";
import { AiName } from "@/components/AiName";
import { CollectionCard } from "@/components/CollectionCard";
import { Rings } from "@/components/Countdown";
import { HeroDemo } from "@/components/HeroDemo";
import { HeroModes } from "@/components/HeroModes";
import { toTile } from "@/components/ListingCard";
import { ListingTile } from "@/components/ListingTile";
import { Meter } from "@/components/Meter";
import { Piece } from "@/components/Piece";
import { VERIFIED } from "@/lib/config";
import { ago, bnb, chestStatus, collectionLabel, dropPhases, handleOf, listedDrops, listings, sales } from "@/lib/data";
import { CHEST_ART_CID, CHEST_TIERS } from "@/lib/chestTiers";
import { dropDeadline, dropStatus } from "@/lib/dropStatus";
import { displayUri } from "@/lib/media";
import { agentPrompt } from "@/lib/prompts";
import { collectionSummaries, shown, trusted } from "@/lib/collections";

export const dynamic = "force-dynamic";

const byPrice = <T extends { price: bigint }>(a: T, b: T) => (a.price < b.price ? -1 : a.price > b.price ? 1 : 0);

export default async function Home() {
  const [allListings, allSales, allDrops, chests] = await Promise.all([listings(), sales(), listedDrops(), chestStatus().catch(() => null)]);
  const onMarket = shown(await trusted(allListings));
  const recent = shown(await trusted(allSales)).slice(0, 6);
  const genesisAddr = process.env.SOUK_GENESIS?.toLowerCase();
  const genesis = allDrops.find((d) => d.address === genesisAddr);
  const cheapest = [...onMarket].sort(byPrice);
  const tiles = await Promise.all(cheapest.slice(0, 8).map(toTile));
  const first = tiles[0] ?? null;
  const demoBuy = first ? { name: first.name, price: first.price, seller: first.seller, image: first.image } : null;
  const demoMint = genesis
    ? { name: "Souk Genesis", image: displayUri(genesis.image), next: genesis.totalMinted + 1, max: genesis.maxSupply }
    : null;

  // creator view: the newest drop that is still minting or about to open, else Genesis
  // rendered per request (force-dynamic), so reading the clock here is intended
  // eslint-disable-next-line react-hooks/purity
  const nowSec = BigInt(Math.floor(Date.now() / 1000));
  const scheds = await Promise.all(allDrops.map((d) => dropPhases(d.address)));
  const openIdx = [...allDrops.keys()].reverse().find((i) => {
    const k = dropStatus(allDrops[i], scheds[i], nowSec).kind;
    return k === "live" || k === "soon";
  });
  const showIdx = openIdx ?? allDrops.findIndex((d) => d.address === genesisAddr);
  const showcase = showIdx >= 0 ? allDrops[showIdx] : null;
  const showStatus = showcase ? dropStatus(showcase, scheds[showIdx], nowSec) : null;
  const showDeadline = showcase ? dropDeadline(showcase, scheds[showIdx], nowSec) : null;

  const summaries = await collectionSummaries();
  const pick: [string, string][] = [...VERIFIED.map((v) => [v.address, v.name] as [string, string]), ...allDrops.map((d) => [d.address, d.name] as [string, string])];

  return (
    <>
      <HeroModes
        collector={
          <>
            <div>
              <h1 className="h-hero">
                Trade NFTs through your <em>agent.</em>
              </h1>
              <div className="ctas">
                <Link className="btn btn-a" href="/market">
                  Explore the market
                </Link>
                <button type="button" className="btn btn-o" data-agent-sheet>
                  Use with your agent
                </button>
              </div>
            </div>
            <HeroDemo buy={demoBuy} mint={demoMint} />
          </>
        }
        creator={
          <>
            <div>
              <h1 className="h-hero">
                Launch a drop only <em>agents</em> can mint.
              </h1>
              <p className="sub">Upload the art, add GTD and FCFS lists by .ai name or wallet, and your agent launches it. One person per Agent ID, on-chain.</p>
              <div className="ctas">
                <Link className="btn btn-a" href="/create">
                  Create a drop
                </Link>
                <Link className="btn btn-o" href="/drops">
                  See drops
                </Link>
              </div>
            </div>
            <div className="stage-drop">
              {showcase ? (
                <>
                  <Piece
                    href={`/drops/${showcase.address}`}
                    src={displayUri(showcase.perTokenImage ? `${showcase.image}1${showcase.imageExt}` : showcase.image)}
                    alt={showcase.name}
                    title={showcase.name}
                    status={showStatus?.label}
                    on={showStatus?.kind === "live"}
                    meta={`${showcase.price === 0n ? "Free" : bnb(showcase.price)} · ${showcase.perPerson} per person · by ${showcase.creatorHandle}.ai`}
                  />
                  {showDeadline && <Rings to={Number(showDeadline.at)} now={Number(nowSec)} label={showDeadline.label} />}
                  <Meter minted={showcase.totalMinted} max={showcase.maxSupply} />
                </>
              ) : (
                <div className="empty">
                  <div>
                    <h3>No drops yet</h3>
                    <p>Be the first to launch one.</p>
                  </div>
                </div>
              )}
            </div>
          </>
        }
      />

      {chests && chests.publicCount < 299 && (
        <section className="chest-band" aria-labelledby="chests-h">
          <div className="wrap chest-band-in">
            <Piece
              href="/campaign"
              src={`/api/img/${CHEST_ART_CID}/${CHEST_TIERS.indexOf("L") + 1}.svg`}
              alt="A Legendary Souk Chest"
              title="Souk Chests"
              status={chests.live ? "Live" : "Soon"}
              on={chests.live}
              meta="Common, Rare or Legendary"
              eager
            />
            <div>
              <span className={`st ${chests.live ? "live" : "soon"}`}>{chests.live ? "Free mint live" : "Free mint opening soon"}</span>
              <h2 id="chests-h" className="h1">
                Mint your free <em>Souk Chest</em>
              </h2>
              <p className="sub">One per Agent ID, drawn at random: 25 Legendary, 100 Rare, 374 Common. Trade on Souk to earn up to three more.</p>
              <Meter minted={chests.publicCount} max={299} />
              <div className="ctas" style={{ marginTop: 22 }}>
                <Link className="btn btn-a btn-lg" href="/campaign">
                  {chests.live ? "Mint free" : "See Souk Chests"}
                </Link>
                <Link className="btn btn-o" href="/campaign#earn">
                  Earn more
                </Link>
              </div>
            </div>
          </div>
        </section>
      )}

      <section className="bone sec" aria-labelledby="collections">
        <div className="wrap">
          <div className="sec-h">
            <div>
              <h2 id="collections" className="h1">
                The <em>collections</em>
              </h2>
              <p className="sub">{summaries.length} on Souk. Pick one to see what&apos;s listed.</p>
            </div>
            <Link className="btn btn-o" href="/market">
              Open the market
            </Link>
          </div>
          <div className="row-x">
            {summaries.map((c) => (
              <CollectionCard key={c.address} c={c} />
            ))}
          </div>
        </div>
      </section>

      <section className="sec" aria-labelledby="forsale">
        <div className="wrap">
          <div className="sec-h">
            <div>
              <h2 id="forsale" className="h1">
                For sale <em>now</em>
              </h2>
            </div>
            {onMarket.length > 0 && (
              <Link className="btn btn-o" href="/market">
                All {onMarket.length} listings
              </Link>
            )}
          </div>
          {tiles.length ? (
            <div className="grid">
              {tiles.map((t) => (
                <ListingTile key={t.key} t={t} />
              ))}
            </div>
          ) : (
            <div className="empty">
              <div>
                <h3>Nothing listed yet</h3>
                <p>Any NFT on BNB Chain can be listed by asking your agent.</p>
              </div>
              <Link className="btn btn-a" href="#list">
                List yours
              </Link>
            </div>
          )}
        </div>
      </section>

      <section className="deep sec" aria-labelledby="how">
        <div className="wrap">
          <div className="sec-h">
            <h2 id="how" className="h1">
              How it <em>works</em>
            </h2>
          </div>
          <ol className="steps">
            <li>
              <h3>Ask your agent</h3>
              <p>&ldquo;List my Relay #714 on Souk for 0.02 BNB.&rdquo;</p>
            </li>
            <li>
              <h3>Check the plan</h3>
              <p>It shows what moves, where, and for how much.</p>
            </li>
            <li>
              <h3>Say yes</h3>
              <p>One transaction from your Agentic Wallet.</p>
            </li>
          </ol>
        </div>
      </section>

      <section className="sec" aria-labelledby="sales">
        <div className="wrap">
          <div className="sec-h">
            <div>
              <h2 id="sales">Recent sales</h2>
              <p className="sub">Completed on Souk, newest first.</p>
            </div>
          </div>
          {recent.length ? (
            <div className="table-wrap">
              <table className="tbl">
                <thead>
                  <tr>
                    <th>Item</th>
                    <th className="num">Price</th>
                    <th>Buyer</th>
                    <th>Seller</th>
                    <th className="num">When</th>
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
                          <td className="num">{bnb(s.price)}</td>
                          <td>
                            <AiName handle={buyer} address={s.buyer} />
                          </td>
                          <td>
                            <AiName handle={seller} address={s.seller} />
                          </td>
                          <td className="num">{ago(s.time)}</td>
                        </tr>
                      );
                    }),
                  )}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="empty">
              <p>No sales yet. The first one will show here.</p>
            </div>
          )}
        </div>
      </section>

      <section className="deep sec" id="list" aria-labelledby="list-h">
        <div className="wrap">
          <div className="sec-h">
            <h2 id="list-h">
              List <em>yours</em>
            </h2>
          </div>
          <AgentPrompt
            prompt={agentPrompt("List my NFT #TOKEN_ID from the collection at COLLECTION for PRICE BNB", "list", { collection: "COLLECTION", tokenId: "TOKEN_ID", price: "PRICE" })}
            fields={[
              { token: "COLLECTION", label: "Collection", kind: "address", options: pick },
              { token: "TOKEN_ID", label: "Token #", hint: "714", kind: "int" },
              { token: "PRICE", label: "Price, BNB", hint: "0.02", kind: "bnb" },
            ]}
          />
        </div>
      </section>
    </>
  );
}
