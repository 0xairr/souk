import Link from "next/link";
import { AiName } from "@/components/AiName";
import { Meter } from "@/components/Meter";
import { soukLaunchpadAbi, soukMarketAbi } from "@/lib/abi";
import { collectionSummaries, trusted } from "@/lib/collections";
import { loadConfig } from "@/lib/config";
import { ago, bnb, collectionLabel, drops, handleOf, sales, stats } from "@/lib/data";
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
  const [st, allDrops, summaries, recentAll, implementation, gifts] = await Promise.all([
    stats(),
    drops(),
    collectionSummaries(),
    sales(),
    ctx.client.readContract({ address: c.launchpad, abi: soukLaunchpadAbi, functionName: "implementation" }),
    ctx.client.readContract({ address: c.market, abi: soukMarketAbi, functionName: "giftCount" }),
  ]);
  const minted = allDrops.reduce((n, d) => n + d.totalMinted, 0);
  const recent = (await trusted(recentAll)).slice(0, 8);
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

      <section className="sec" aria-labelledby="drops">
        <div className="wrap">
          <div className="sec-h">
            <h2 id="drops">Drops</h2>
          </div>
          {allDrops.length ? (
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
                  {[...allDrops].reverse().map((d) => (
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
          <dl className="kv">
            <dt>Market</dt>
            <dd>{scan(c.market)}</dd>
            <dt>Launchpad v3 (current)</dt>
            <dd>{scan(c.launchpad)}</dd>
            <dt>Drop contract v3</dt>
            <dd>{scan(implementation.toLowerCase())}</dd>
            {[
              ["Launchpad v2 (retired)", c.launchpadV2],
              ["Launchpad v1 (retired)", c.launchpadV1],
            ].map(([label, a]) =>
              a ? (
                <div key={label} style={{ display: "contents" }}>
                  <dt>{label}</dt>
                  <dd>
                    {scan(a)} <span className="note">no new drops; its drops and mints still count here</span>
                  </dd>
                </div>
              ) : null,
            )}
            <dt>Agent ID registry</dt>
            <dd>{scan(c.registry)}</dd>
          </dl>
          <ul className="plain" style={{ marginTop: 22 }}>
            <li>The market and launchpad have no owner: no admin, pause, fee or upgrade.</li>
            <li>A drop&apos;s creator can only edit its list, end the mint early (never before or during GTD), collect proceeds, mint the team reserve fixed at creation, and, only if the drop was created revealable, swap its art once.</li>
            <li>The website can hide a drop from this site and unpin art it uploaded. That never touches tokens.</li>
            <li>Left out of the numbers: {own.length ? own.map((h) => (h.startsWith("0x") ? h : `${h}.ai`)).join(", ") : "none yet"}.</li>
          </ul>
        </div>
      </section>
    </>
  );
}
