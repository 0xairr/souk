import { CLAIM_CHESTS, PUBLIC_CHESTS, tierOfArt } from "@/lib/campaign";
import Link from "next/link";
import { AiName } from "@/components/AiName";
import { Meter } from "@/components/Meter";
import { soukLaunchpadAbi, soukMarketAbi } from "@/lib/abi";
import { collectionSummaries, trusted } from "@/lib/collections";
import { loadConfig } from "@/lib/config";
import { ago, bnb, campaign, collectionLabel, drops, handleOf, sales, stats } from "@/lib/data";
import { readerCtx } from "@/lib/server";

export const dynamic = "force-dynamic";
export const metadata = { title: "Souk analytics" };

const scan = (a: string) => (
  <a className="addr" href={`https://bscscan.com/address/${a}`}>
    {`${a.slice(0, 6)}…${a.slice(-4)}`}
  </a>
);

/** Live numbers read from the contracts. Souk's own wallets are left out of every figure. */
export default async function StatsPage() {
  const c = loadConfig();
  const ctx = readerCtx();
  const [st, allDrops, summaries, recentAll, implementation, gifts, chests] = await Promise.all([
    stats(),
    drops(),
    collectionSummaries(),
    sales(),
    ctx.client.readContract({ address: c.launchpad, abi: soukLaunchpadAbi, functionName: "implementation" }),
    ctx.client.readContract({ address: c.market, abi: soukMarketAbi, functionName: "giftCount" }),
    campaign(),
  ]);
  const minted = allDrops.reduce((n, d) => n + d.totalMinted, 0) + (chests?.total ?? 0);
  const chestHolders = chests ? chests.people.filter((p) => p.chests > 0).length : 0;
  const chestPeople = chests ? new Set(chests.minters.filter((m) => m.kind !== 1).map((m) => m.to)).size : 0;
  const legendary = chests ? chests.tokens.filter((t) => tierOfArt(t.art) === "Legendary").length : 0;
  const recent = (await trusted(recentAll)).slice(0, 8);
  // the tables show the current launchpad's public drops; every number above still counts all drops
  const unlisted = c.unlistedDrops;
  const current = allDrops.filter((d) => d.version === 3 && !unlisted.has(d.address));
  const top = summaries.filter((s) => s.sold > 0 || s.listed > 0).slice(0, 8);
  const own = await Promise.all([...c.ownWallets].map(async (a) => (await handleOf(a as `0x${string}`)) ?? `${a.slice(0, 6)}…${a.slice(-4)}`));

  return (
    <>
      <section className="wrap page-h">
        <h1>Analytics</h1>
        <p className="sub">Live from BNB Chain.</p>
      </section>

      <section className="wrap" aria-label="Headline numbers">
        <dl className="stats stats--4">
          <div>
            <dt className="num">{st.agentIdsActive.toLocaleString("en")}</dt>
            <dd>Agent IDs used Souk</dd>
          </div>
          <div>
            <dt className="num">{st.trades.toLocaleString("en")}</dt>
            <dd>Trades</dd>
          </div>
          <div>
            <dt className="num">{bnb(st.volumeWei).replace(" BNB", "")}</dt>
            <dd>
              Volume<small>BNB</small>
            </dd>
          </div>
          <div>
            <dt className="num">{st.minters.toLocaleString("en")}</dt>
            <dd>Minters</dd>
          </div>
        </dl>
        <dl className="stats stats--4" style={{ borderTop: 0 }}>
          <div>
            <dt className="num">{st.liveListings}</dt>
            <dd>Listed now</dd>
          </div>
          <div>
            <dt className="num">{allDrops.length}</dt>
            <dd>Drops launched</dd>
          </div>
          <div>
            <dt className="num">{minted.toLocaleString("en")}</dt>
            <dd>
              Tokens minted<small>all wallets</small>
            </dd>
          </div>
          <div>
            <dt className="num">{gifts.toString()}</dt>
            <dd>
              Gifts sent<small>all wallets</small>
            </dd>
          </div>
        </dl>
      </section>

      {chests && (
        <section className="bone sec" aria-labelledby="chests-h">
          <div className="wrap">
            <div className="sec-h">
              <h2 id="chests-h">Souk Chests</h2>
              <Link className="micro" href="/campaign">
                Campaign page
              </Link>
            </div>
            <dl className="stats stats--4">
              <div>
                <dt className="num">{chests.publicCount}</dt>
                <dd>
                  Free mints<small>of {PUBLIC_CHESTS}</small>
                </dd>
              </div>
              <div>
                <dt className="num">{chests.claimCount}</dt>
                <dd>
                  Earned by trading<small>of {CLAIM_CHESTS}</small>
                </dd>
              </div>
              <div>
                <dt className="num">{chestPeople}</dt>
                <dd>
                  Agent IDs<small>minted or claimed</small>
                </dd>
              </div>
              <div>
                <dt className="num">{chestHolders}</dt>
                <dd>
                  Holders<small>{legendary} Legendary found</small>
                </dd>
              </div>
            </dl>
            <p className="note" style={{ marginTop: 14 }}>
              {chests.total} of 499 minted in all, including the team&apos;s 10. Team wallets are left out of the people counts.
            </p>
          </div>
        </section>
      )}

      <section className="sec" aria-labelledby="drops">
        <div className="wrap">
          <div className="sec-h">
            <h2 id="drops">Drops</h2>
          </div>
          {current.length ? (
            <div className="table-wrap">
              <table className="tbl">
                <thead>
                  <tr>
                    <th>Drop</th>
                    <th>Creator</th>
                    <th className="num">Price</th>
                    <th style={{ minWidth: 180 }}>Minted</th>
                  </tr>
                </thead>
                <tbody>
                  {[...current].reverse().map((d) => (
                    <tr key={d.address}>
                      <td>
                        <Link href={`/drops/${d.address}`}>{d.name}</Link>
                      </td>
                      <td>
                        <AiName handle={d.creatorHandle} />
                      </td>
                      <td className="num">{d.price === 0n ? "Free" : bnb(d.price)}</td>
                      <td>
                        <Meter minted={d.totalMinted} max={d.maxSupply} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="empty">
              <p>No drops yet.</p>
            </div>
          )}
        </div>
      </section>

      <section className="bone sec" aria-labelledby="cols">
        <div className="wrap">
          <div className="sec-h">
            <h2 id="cols">Collections</h2>
          </div>
          {top.length ? (
            <div className="table-wrap">
              <table className="tbl">
                <thead>
                  <tr>
                    <th>Collection</th>
                    <th className="num">Floor</th>
                    <th className="num">Listed</th>
                    <th className="num">Sold</th>
                  </tr>
                </thead>
                <tbody>
                  {await Promise.all(
                    top.map(async (s) => (
                      <tr key={s.address}>
                        <td>
                          <Link href={`/c/${s.address}`}>{(await collectionLabel(s.address))?.name ?? s.address}</Link>
                        </td>
                        <td className="num">{s.floor === null ? "None" : bnb(s.floor)}</td>
                        <td className="num">{s.listed}</td>
                        <td className="num">{s.sold}</td>
                      </tr>
                    )),
                  )}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="empty">
              <p>No listings or sales yet.</p>
            </div>
          )}
        </div>
      </section>

      <section className="sec" aria-labelledby="sales">
        <div className="wrap">
          <div className="sec-h">
            <h2 id="sales">Latest sales</h2>
          </div>
          {recent.length ? (
            <div className="table-wrap">
              <table className="tbl">
                <thead>
                  <tr>
                    <th>Item</th>
                    <th className="num">Price</th>
                    <th>Buyer</th>
                    <th className="num">When</th>
                  </tr>
                </thead>
                <tbody>
                  {await Promise.all(
                    recent.map(async (s, i) => {
                      const [label, buyer] = await Promise.all([collectionLabel(s.collection), handleOf(s.buyer)]);
                      return (
                        <tr key={i}>
                          <td>
                            <Link href={`/c/${s.collection}/${s.tokenId}`}>{`${label?.name} #${s.tokenId}`}</Link>
                          </td>
                          <td className="num">{bnb(s.price)}</td>
                          <td>
                            <AiName handle={buyer} address={s.buyer} />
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
              <p>No sales yet.</p>
            </div>
          )}
        </div>
      </section>

      <section className="deep sec" id="contracts" aria-labelledby="contracts-h">
        <div className="wrap">
          <div className="sec-h">
            <h2 id="contracts-h">Contracts</h2>
            <span className="micro">Verified on BscScan</span>
          </div>
          <div className="table-wrap">
            <table className="tbl contracts">
              <thead>
                <tr>
                  <th>Contract</th>
                  <th>What it does</th>
                  <th>Who can change it</th>
                  <th>Address</th>
                </tr>
              </thead>
              <tbody>
                {[
                  {
                    name: c.marketV2 ? "Market (escrow)" : "Market",
                    does: c.marketV2 ? "Souk Chests listings, offers and gifts" : "Listings, sales, offers and gifts",
                    power: "Nobody",
                    addr: c.market,
                  },
                  ...(c.marketV2
                    ? [{ name: "Market (signed listings)", does: "Listings that stay in the seller's wallet until sold", power: "Nobody", addr: c.marketV2 }]
                    : []),
                  { name: "Launchpad", does: "Creates drops", power: "Nobody", addr: c.launchpad },
                  {
                    name: "Drop contract",
                    does: "The template every drop copies",
                    power: "Each drop's creator: its list, ending early, proceeds, the team reserve, one optional reveal",
                    addr: implementation.toLowerCase(),
                  },
                  ...(chests ? [{ name: "Souk Chests", does: "The chest campaign: free mint and earned claims", power: "Nobody (the one-time team mint is used)", addr: chests.chests }] : []),
                  { name: "Agent ID registry", does: "The .ai names, run by Binance", power: "Not Souk's", addr: c.registry },
                ].map((r) => (
                  <tr key={r.name}>
                    <td>
                      <b>{r.name}</b>
                    </td>
                    <td>{r.does}</td>
                    <td>{r.power}</td>
                    <td>{scan(r.addr)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="note" style={{ marginTop: 18 }}>
            No admin, pause, fee or upgrade anywhere. The website can hide a drop from this site; that never touches tokens.
          </p>
          <p className="note">
            Numbers include earlier, retired contract versions and leave out Souk&apos;s own wallets (
            {own.length ? own.map((h) => (h.startsWith("0x") ? h : `${h}.ai`)).join(", ") : "none"}).
          </p>
        </div>
      </section>
    </>
  );
}
