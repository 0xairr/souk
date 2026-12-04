import Link from "next/link";
import { AgentPrompt } from "@/components/AgentPrompt";
import { AiName } from "@/components/AiName";
import { AutoRefresh } from "@/components/AutoRefresh";
import { Piece } from "@/components/Piece";
import { CLAIM_CHESTS, MIN_SALE, PUBLIC_CHESTS, TASKS, tierOfArt, type Task } from "@/lib/campaign";
import { CHEST_ART_CID } from "@/lib/chestTiers";
import { addressOfName, campaign } from "@/lib/data";
import { agentPrompt } from "@/lib/prompts";
import { formatEther } from "viem";

export const dynamic = "force-dynamic";
export const metadata = { title: "Souk Chests" };

const TASK_TEXT: Record<Task, { title: string; how: string }> = {
  buy: { title: "Buy", how: `Buy any NFT on Souk for at least ${formatEther(MIN_SALE)} BNB.` },
  sell: { title: "Sell", how: `Sell any NFT on Souk for at least ${formatEther(MIN_SALE)} BNB.` },
  gift: { title: "Gift", how: "Gift any NFT to a .ai name through Souk." },
};
const nowSeconds = () => BigInt(Math.floor(Date.now() / 1000));
const art = (n: number) => `/api/img/${CHEST_ART_CID}/${n}.svg`;
const when = (s: bigint) => {
  const d = new Date(Number(s) * 1000);
  return `${d.toLocaleString("en-US", { month: "short", day: "numeric", timeZone: "UTC" })}, ${d.toISOString().slice(11, 16)} UTC`;
};

export default async function CampaignPage({ searchParams }: { searchParams: Promise<{ name?: string }> }) {
  const q = (await searchParams).name?.trim().toLowerCase().replace(/\.ai$/, "") ?? "";
  const asked = /^[a-z0-9]{1,64}$/.test(q) ? q : "";
  const c = await campaign();
  const now = nowSeconds();
  const open = !!c && now >= c.start;
  const soldOut = !!c && c.publicCount >= PUBLIC_CHESTS;
  const askedAddr = c && asked ? await addressOfName(asked) : null;
  const me = askedAddr ? c?.people.find((p) => p.address === askedAddr) : undefined;
  const top = c ? c.people.filter((p) => p.chests > 0).slice(0, 25) : [];
  const legendaryOut = c ? c.tokens.filter((t) => tierOfArt(t.art) === "Legendary").length : 0;
  const latest = c ? c.tokens.map((t, i) => ({ id: i + 1, ...t })).slice(-8).reverse() : [];
  const teamTiers = c?.teamMinted
    ? c.tokens.slice(0, 10).reduce((m, t) => ((m[tierOfArt(t.art) ?? "Common"] += 1), m), { Common: 0, Rare: 0, Legendary: 0 })
    : null;
  const pct = (n: number, of: number) => `${Math.min(100, (n / of) * 100).toFixed(1)}%`;

  return (
    <>
      {c && <AutoRefresh seconds={15} />}
      <section className="wrap page-h">
        <h1>
          Souk <em>Chests</em>
        </h1>
        <p className="sub">One free mystery chest per Agent ID. Trade on Souk to claim more. Each one is Common, Rare or Legendary, drawn at random.</p>
      </section>

      <section className="wrap" aria-label="Campaign status">
        <dl className="stats stats--4">
          <div>
            <dt className="num">{c ? c.publicCount : 0}</dt>
            <dd>
              Minted<small>of {PUBLIC_CHESTS} free</small>
              <span className="bar" aria-hidden="true">
                <span style={{ width: pct(c?.publicCount ?? 0, PUBLIC_CHESTS) }} />
              </span>
            </dd>
          </div>
          <div>
            <dt className="num">{c ? c.claimCount : 0}</dt>
            <dd>
              Claimed<small>of {CLAIM_CHESTS} for trading</small>
              <span className="bar" aria-hidden="true">
                <span style={{ width: pct(c?.claimCount ?? 0, CLAIM_CHESTS) }} />
              </span>
            </dd>
          </div>
          <div>
            <dt className="num">{c ? legendaryOut : 0}</dt>
            <dd>
              Legendary found<small>of 25</small>
            </dd>
          </div>
          <div>
            <dt className="num">{c ? c.total : 0}</dt>
            <dd>
              Chests in all<small>of 499</small>
            </dd>
          </div>
        </dl>
      </section>

      <section className="sec" aria-labelledby="mint">
        <div className="wrap split">
          <div>
            <div className="sec-h">
              <h2 id="mint">
                1. <em>Mint</em> yours
              </h2>
            </div>
            <p className="lede">
              Free, one per Agent ID, first come first served. Your chest is drawn at random from the ones left: Common, Rare or Legendary.
            </p>
            {!c ? (
              <p className="note">Opening soon.</p>
            ) : !open ? (
              <p className="note">Opens {when(c.start)}.</p>
            ) : soldOut ? (
              <p className="note">All {PUBLIC_CHESTS} are minted. You can still claim chests by trading, below.</p>
            ) : (
              <AgentPrompt title="Mint a chest" prompt={agentPrompt("Mint my free Souk Chest", "chest-mint", {})} />
            )}
          </div>
          <div>
            <div className="sec-h">
              <h2 id="earn">
                2. <em>Earn</em> more
              </h2>
            </div>
            <ul className="plain">
              {TASKS.map((t) => (
                <li key={t}>
                  <strong>{TASK_TEXT[t].title}.</strong> {TASK_TEXT[t].how}
                </li>
              ))}
            </ul>
            <p className="note">Each one earns a chest, once per person, with someone you haven&apos;t earned a chest with before.</p>
            {c && open && c.claimCount < CLAIM_CHESTS && (
              <AgentPrompt title="Claim earned chests" prompt={agentPrompt("Claim my earned Souk Chest", "chest-claim", {})} />
            )}
          </div>
        </div>
      </section>

      {latest.length > 0 && (
        <section className="bone sec" aria-labelledby="latest">
          <div className="wrap">
            <div className="sec-h">
              <h2 id="latest">Just opened</h2>
              <span className="micro">{c!.total} of 499 minted</span>
            </div>
            <div className="grid">
              {latest.map((t) => (
                <Piece
                  key={t.id}
                  href={`/c/${c!.chests}/${t.id}`}
                  src={art(t.art)}
                  alt={`Souk Chest #${t.id}`}
                  title={`Chest #${t.id}`}
                  status={tierOfArt(t.art) ?? undefined}
                  on={tierOfArt(t.art) === "Legendary"}
                  meta={<AiName handle={c!.handles.get(t.owner) ?? null} address={t.owner} />}
                />
              ))}
            </div>
          </div>
        </section>
      )}

      <section className="sec" aria-labelledby="progress">
        <div className="wrap">
          <div className="sec-h">
            <h2 id="progress">Your chests</h2>
          </div>
          <form className="row" action="/campaign#progress" method="get" style={{ alignItems: "end" }}>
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
              {!c ? (
                <p className="note">The campaign hasn&apos;t opened yet.</p>
              ) : !askedAddr ? (
                <p className="note">No one holds {asked}.ai.</p>
              ) : (
                <dl className="facts" style={{ gridTemplateColumns: "repeat(5, minmax(0, 1fr))" }}>
                  {TASKS.map((t) => {
                    const s = me?.tasks[t];
                    return (
                      <div key={t}>
                        <span className="micro">{TASK_TEXT[t].title}</span>
                        <div className="v">{s?.claimed ? "Claimed" : s?.claimable != null ? "Ready to claim" : "Not yet"}</div>
                      </div>
                    );
                  })}
                  <div>
                    <span className="micro">Chests held</span>
                    <div className="v">{me?.chests ?? 0}</div>
                  </div>
                  <div>
                    <span className="micro">Rarest</span>
                    <div className="v">{!me?.chests ? "–" : me.tiers.Legendary ? "Legendary" : me.tiers.Rare ? "Rare" : "Common"}</div>
                  </div>
                </dl>
              )}
            </div>
          )}
        </div>
      </section>

      <section className="bone sec" aria-labelledby="board">
        <div className="wrap">
          <div className="sec-h">
            <h2 id="board">Holders</h2>
            {c && <span className="micro">live</span>}
          </div>
          {top.length ? (
            <div className="table-wrap">
              <table className="tbl">
                <thead>
                  <tr>
                    <th>#</th>
                    <th>Holder</th>
                    <th className="num">Chests</th>
                    <th className="num">Legendary</th>
                    <th className="num">Rare</th>
                    <th className="num">Claimed</th>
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
                      <td className="num">{p.tiers.Legendary}</td>
                      <td className="num">{p.tiers.Rare}</td>
                      <td className="num">{p.claimed}/3</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="empty">
              <p>No chests yet. Holders appear as soon as people mint.</p>
            </div>
          )}
        </div>
      </section>

      <section className="deep sec" aria-labelledby="fair">
        <div className="wrap">
          <div className="sec-h">
            <h2 id="fair">How it stays fair</h2>
          </div>
          <ul className="plain">
            <li>
              499 chests: {PUBLIC_CHESTS} free to mint, {CLAIM_CHESTS} claimed by trading, 10 for the team, minted before the public mint opened and drawn
              the same random way{teamTiers ? ` (they drew ${teamTiers.Legendary} Legendary, ${teamTiers.Rare} Rare, ${teamTiers.Common} Common)` : ""}. Team
              wallets can&apos;t use the free mint or claim. Once all 499 exist there are exactly 25 Legendary, 100 Rare and 374 Common.
            </li>
            <li>
              Each chest is drawn at random from the ones not yet minted, so nobody can wait for a rare one. Rarity is written in the contract, not on a server.
            </li>
            <li>
              The contract checks every claim against Souk&apos;s own on-chain sale and gift records: one chest per task per person, a different person on the
              other side, sales of at least {formatEther(MIN_SALE)} BNB, and a pair of people counts once.
            </li>
            <li>No promise of value: NFT prices can go to zero.</li>
          </ul>
          {c && (
            <p className="note" style={{ marginTop: 18 }}>
              Contract: <Link href={`https://bscscan.com/address/${c.chests}#code`}>{c.chests}</Link> · Data for agents:{" "}
              <Link href="/api/campaign">/api/campaign</Link>
            </p>
          )}
        </div>
      </section>
    </>
  );
}
