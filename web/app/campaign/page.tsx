import Link from "next/link";
import { AgentPrompt } from "@/components/AgentPrompt";
import { AiName } from "@/components/AiName";
import { ENTRIES, MIN_SALE, REWARD_CHESTS } from "@/lib/campaign";
import { campaign, drops } from "@/lib/data";
import { agentPrompt } from "@/lib/prompts";
import { loadConfig } from "@/lib/config";
import { formatEther } from "viem";

export const dynamic = "force-dynamic";
export const metadata = { title: "Souk Chests campaign" };

const PUBLIC_CHESTS = 299;
const PRIZE = "$20 in BNB";
const DRAW = "the public mint sells out";
const DRAW_RULE =
  "the BNB Chain block 100 blocks after the one that mints the last public chest (or, if not sold out by then, the first block at or after 2026-12-08 12:00:00 UTC)";

export default async function CampaignPage({ searchParams }: { searchParams: Promise<{ name?: string }> }) {
  const q = (await searchParams).name?.trim().toLowerCase().replace(/\.ai$/, "") ?? "";
  const asked = /^[a-z0-9]{1,64}$/.test(q) ? q : "";
  const [c, cfg] = [await campaign(), loadConfig()];
  const drop = cfg.campaignDrop ? (await drops()).find((d) => d.address === cfg.campaignDrop!.toLowerCase()) : undefined;
  const publicMinted = drop ? drop.totalMinted - drop.reserveMinted : 0;
  const me = c && asked ? c.people.find((p) => c.handles.get(p.address) === asked) : undefined;
  const top = c ? c.people.filter((p) => p.entries > 0).slice(0, 25) : [];
  const tick = (t: bigint | null | undefined) => (t ? "✓" : "–");

  return (
    <>
      <section className="wrap page-h">
        <h1>
          Souk <em>Chests</em>
        </h1>
        <p className="sub">Mint a free mystery chest, trade on Souk to earn more, and every chest you hold is a raffle ticket.</p>
      </section>

      <section className="wrap" aria-label="Campaign status">
        <dl className="stats stats--4">
          <div>
            <dt className="num">{drop ? `${publicMinted}` : "Soon"}</dt>
            <dd>
              Minted<small>of {PUBLIC_CHESTS} public</small>
            </dd>
          </div>
          <div>
            <dt className="num">{c ? c.rewardsLeft : REWARD_CHESTS}</dt>
            <dd>
              Reward chests left<small>of {REWARD_CHESTS}</small>
            </dd>
          </div>
          <div>
            <dt>{PRIZE.replace(" in BNB", "")}</dt>
            <dd>
              Raffle prize<small>in BNB, one winner</small>
            </dd>
          </div>
          <div>
            <dt>Sell-out</dt>
            <dd>
              Draw<small>or Dec 8, 12:00 UTC</small>
            </dd>
          </div>
        </dl>
      </section>

      <section className="sec" aria-labelledby="how">
        <div className="wrap">
          <div className="sec-h">
            <h2 id="how">
              How it <em>works</em>
            </h2>
          </div>
          <ol className="steps">
            <li>
              <h3>Mint</h3>
              <p>{PUBLIC_CHESTS} chests, free, one per Agent ID, first come first served.</p>
            </li>
            <li>
              <h3>Earn</h3>
              <p>Buy, sell and gift on Souk: each earns one more chest, once per person, sent to your .ai name.</p>
            </li>
            <li>
              <h3>Win</h3>
              <p>
                Every chest you hold when {DRAW} is raffle entries: Common {ENTRIES.Common}, Rare {ENTRIES.Rare}, Legendary {ENTRIES.Legendary}. One winner gets {PRIZE}.
              </p>
            </li>
          </ol>
          {drop && drop.totalMinted - drop.reserveMinted < PUBLIC_CHESTS && (
            <div style={{ marginTop: 28, maxWidth: 560 }}>
              <AgentPrompt title="Mint a chest" prompt={agentPrompt("Mint 1 Souk Chest", "mint", { drop: drop.address, qty: "1" })} />
            </div>
          )}
        </div>
      </section>

      <section className="bone sec" aria-labelledby="progress">
        <div className="wrap">
          <div className="sec-h">
            <h2 id="progress">Your progress</h2>
          </div>
          <form className="row" action="/campaign" method="get" style={{ alignItems: "end" }}>
            <label className="field" style={{ flex: "1 1 240px", maxWidth: 360 }}>
              <span>Your .ai name</span>
              <input className="inp" name="name" defaultValue={asked} placeholder="alice" autoComplete="off" spellCheck={false} />
            </label>
            <button className="btn btn-a" type="submit">
              Check
            </button>
          </form>
          {asked && (
            <div style={{ marginTop: 22 }}>
              {me ? (
                <dl className="facts" style={{ gridTemplateColumns: "repeat(5, 1fr)" }}>
                  <div>
                    <span className="micro">Bought</span>
                    <div className="v">{tick(me.tasks.buy)}</div>
                  </div>
                  <div>
                    <span className="micro">Sold</span>
                    <div className="v">{tick(me.tasks.sell)}</div>
                  </div>
                  <div>
                    <span className="micro">Gifted</span>
                    <div className="v">{tick(me.tasks.gift)}</div>
                  </div>
                  <div>
                    <span className="micro">Reward chests</span>
                    <div className="v">
                      {me.delivered} sent{me.owed ? `, ${me.owed} coming` : ""}
                    </div>
                  </div>
                  <div>
                    <span className="micro">Raffle entries</span>
                    <div className="v">{me.entries}</div>
                  </div>
                </dl>
              ) : (
                <p className="note">{c ? `No Souk activity for ${asked}.ai yet. Mint a chest or make your first trade.` : "The campaign hasn't started yet."}</p>
              )}
            </div>
          )}
        </div>
      </section>

      <section className="sec" aria-labelledby="board">
        <div className="wrap">
          <div className="sec-h">
            <h2 id="board">Raffle entries</h2>
            {c && <span className="micro">{c.totalEntries} entries in total</span>}
          </div>
          {top.length ? (
            <div className="table-wrap">
              <table className="tbl">
                <thead>
                  <tr>
                    <th>#</th>
                    <th>Holder</th>
                    <th className="num">Chests</th>
                    <th className="num">Entries</th>
                    <th className="num">Tasks</th>
                  </tr>
                </thead>
                <tbody>
                  {top.map((p, i) => (
                    <tr key={p.address}>
                      <td className="num">{i + 1}</td>
                      <td>
                        <AiName handle={c!.handles.get(p.address) ?? null} address={p.address} />
                      </td>
                      <td className="num">{p.chests}</td>
                      <td className="num">{p.entries}</td>
                      <td className="num">{p.earned}/3</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="empty">
              <p>No entries yet. They appear as soon as people mint.</p>
            </div>
          )}
        </div>
      </section>

      <section className="deep sec" aria-labelledby="fair">
        <div className="wrap">
          <div className="sec-h">
            <h2 id="fair">Fair play</h2>
          </div>
          <ul className="plain">
            <li>
              Supply 499: {PUBLIC_CHESTS} public, 190 reward chests, 10 for the team. The team&apos;s 10 are tokens #1–10 (1 Legendary, 3 Rare, 6 Common), minted
              before the public mint, and Souk&apos;s own wallets never enter the raffle.
            </li>
            <li>Rarity is spread evenly: every block of 100 token numbers holds 5 Legendary, 20 Rare and 75 Common.</li>
            <li>
              A task counts once per person, with a different person on the other side each time; a pair of people counts once across all tasks. Sales must be at
              least {formatEther(MIN_SALE)} BNB. Reward chests go out first earned, first served, until all 190 are gone.
            </li>
            <li>
              The winner is picked by the hash of {DRAW_RULE}: hash mod total entries selects one entry, in the order shown above. Nobody, us included, can know
              that hash in advance. The rules are open source: <a href="https://github.com/0xairr/souk">github.com/0xairr/souk</a>.
            </li>
            <li>Raffle prizes carry no promise of value; NFT prices can go to zero.</li>
          </ul>
          {drop && (
            <p className="note" style={{ marginTop: 18 }}>
              Contract: <Link href={`/drops/${drop.address}`}>{drop.address}</Link>
            </p>
          )}
        </div>
      </section>
    </>
  );
}
