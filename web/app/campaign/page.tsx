import Link from "next/link";
import { AgentPrompt } from "@/components/AgentPrompt";
import { AiName } from "@/components/AiName";
import { AutoRefresh } from "@/components/AutoRefresh";
import { Clock } from "@/components/Countdown";
import { Meter } from "@/components/Meter";
import { Piece } from "@/components/Piece";
import { CLAIM_CHESTS, MIN_SALE, PUBLIC_CHESTS, TASK_ID, TASKS, tierOfArt, type Task } from "@/lib/campaign";
import { CHEST_ART_CID, CHEST_TIERS, type Tier } from "@/lib/chestTiers";
import { addressOfName, campaign, listings } from "@/lib/data";
import { agentPrompt } from "@/lib/prompts";
import { formatEther } from "viem";

export const dynamic = "force-dynamic";
export const metadata = { title: "Souk Chests" };

const MIN = formatEther(MIN_SALE);
const TASK_TEXT: Record<Task, { title: string; how: string; href: string; cta: string }> = {
  buy: { title: "Buy", how: `Buy any NFT on Souk for at least ${MIN} BNB. A chest someone listed counts.`, href: "/market", cta: "Go to the market" },
  sell: { title: "Sell", how: `Sell any NFT on Souk for at least ${MIN} BNB. Your chest counts.`, href: "/sell", cta: "List an NFT" },
  gift: { title: "Gift", how: "Send any NFT you own to a friend's .ai name through Souk. They keep it, you earn a chest.", href: "/market", cta: "Pick an NFT" },
};
const TIER_COUNT: Record<Tier, number> = { Common: 374, Rare: 100, Legendary: 25 };
const sample = (t: "C" | "R" | "L") => CHEST_TIERS.indexOf(t) + 1;
const art = (n: number) => `/api/img/${CHEST_ART_CID}/${n}.svg`;
const nowSeconds = () => BigInt(Math.floor(Date.now() / 1000));
const when = (s: bigint) => {
  const d = new Date(Number(s) * 1000);
  return `${d.toLocaleString("en-US", { month: "short", day: "numeric", timeZone: "UTC" })}, ${d.toISOString().slice(11, 16)} UTC`;
};
const ownerText = (handle: string | null, address: string) => (handle ? `${handle}.ai` : `${address.slice(0, 6)}…${address.slice(-4)}`);
const emptyTiers = (): Record<Tier, number> => ({ Common: 0, Rare: 0, Legendary: 0 });

export default async function CampaignPage({ searchParams }: { searchParams: Promise<{ name?: string }> }) {
  const q = (await searchParams).name?.trim().toLowerCase().replace(/\.ai$/, "") ?? "";
  const asked = /^[a-z0-9]{1,64}$/.test(q) ? q : "";
  const c = await campaign();
  const forSale = c ? (await listings().catch(() => [])).filter((l) => l.collection.toLowerCase() === c.chests.toLowerCase()) : [];
  const now = nowSeconds();
  const open = !!c && now >= c.start;
  const soldOut = !!c && c.publicCount >= PUBLIC_CHESTS;
  const askedAddr = c && asked ? await addressOfName(asked) : null;
  const me = askedAddr ? c?.people.find((p) => p.address === askedAddr) : undefined;
  const top = c ? c.people.filter((p) => p.chests > 0).slice(0, 25) : [];
  const latest = c ? c.tokens.map((t, i) => ({ id: i + 1, ...t })).slice(-8).reverse() : [];
  const found = emptyTiers();
  for (const t of c?.tokens ?? []) found[tierOfArt(t.art) ?? "Common"]++;
  const team = c?.teamMinted ? emptyTiers() : null;
  if (team) for (const t of c!.tokens.slice(0, 10)) team[tierOfArt(t.art) ?? "Common"]++;
  const claimedFor = (t: Task) => (c ? c.claims.filter((x) => x.task === TASK_ID[t]).length : 0);
  const st = !c
    ? { kind: "soon", label: "Opening soon" }
    : soldOut
      ? { kind: "", label: "Free mint sold out" }
      : open
        ? { kind: "live", label: "Minting now" }
        : { kind: "soon", label: `Opens ${when(c.start)}` };

  return (
    <>
      {c && <AutoRefresh seconds={15} />}

      {/* the mint, laid out like a drop page */}
      <section className="wrap item">
        <Piece src={art(sample("L"))} alt="A Legendary Souk Chest" eager title="Souk Chests" status="Legendary" on meta="499 chests · BNB Chain" />
        <div>
          <Link className="back" href="/drops">
            Drops
          </Link>
          <div>
            <span className={`st ${st.kind}`}>{st.label}</span>
          </div>
          <h1 style={{ marginTop: 12 }}>
            Souk <em>Chests</em>
          </h1>
          <p className="sub">
            One free mystery chest for every Agent ID. Trade on Souk to earn more. Each is Common, Rare or Legendary, drawn at random when you mint.
          </p>
          <div className="facts">
            <div>
              <span className="micro">Price</span>
              <div className="v">Free</div>
            </div>
            <div>
              <span className="micro">Free mint</span>
              <div className="v">{PUBLIC_CHESTS}</div>
            </div>
            <div>
              <span className="micro">Per Agent ID</span>
              <div className="v">1</div>
            </div>
          </div>
          {c && !open && (
            <>
              <div className="micro">Opens in</div>
              <div style={{ marginTop: 8 }}>
                <Clock to={Number(c.start)} now={Number(now)} />
              </div>
            </>
          )}
          <Meter minted={c?.publicCount ?? 0} max={PUBLIC_CHESTS} />

          <ol className="howto">
            <li>
              <b>Get set up.</b> You need an Agent ID (a .ai name) and Developer Mode on in your Binance Agentic Wallet.
            </li>
            <li>
              <b>Copy this to your agent.</b> Press the button below and paste it into your agent&apos;s chat.
            </li>
            <li>
              <b>Say yes.</b> Your agent shows you the transaction first. Approve it and the chest lands in your wallet.
            </li>
          </ol>

          <div style={{ marginTop: 22 }}>
            {soldOut ? (
              <div className="empty">
                <div>
                  <h3>Free mint sold out</h3>
                  <p>You can still earn a chest by trading on Souk.</p>
                </div>
                <a className="btn btn-o" href="#earn">
                  Earn a chest
                </a>
              </div>
            ) : (
              <AgentPrompt title={open ? "Mint with your agent" : "Mint when it opens"} prompt={agentPrompt("Mint my free Souk Chest", "chest-mint", {})} />
            )}
          </div>
        </div>
      </section>

      {/* earn more */}
      <section className="bone sec" aria-labelledby="earn-h" id="earn">
        <div className="wrap">
          <div className="sec-h">
            <h2 id="earn-h">
              Earn <em>more</em> chests
            </h2>
            <span className="micro">
              {c ? c.claimsLeft : CLAIM_CHESTS} of {CLAIM_CHESTS} left
            </span>
          </div>
          <p className="lede" style={{ maxWidth: 680 }}>
            The quickest way: list the chest you minted. When someone buys it, you <em>both</em> earn a new chest, you for
            selling and them for buying. Each new chest is drawn at random, so it can be Rare or Legendary.
          </p>
          {c && open && (
            <ol className="howto" style={{ marginTop: 28 }}>
              <li>
                <b>List your chest for {MIN} BNB.</b> Your agent picks a Common chest (never a Rare or Legendary) and shows the transaction before
                anything is sent.
                <div style={{ marginTop: 12, maxWidth: 620 }}>
                  <AgentPrompt title="List my chest" prompt={agentPrompt(`List my Souk Chest for ${MIN} BNB`, "list", { collection: c.chests, price: MIN })} />
                </div>
              </li>
              <li>
                <b>Buy someone else&apos;s.</b> {forSale.length ? `${forSale.length} chest${forSale.length === 1 ? " is" : "s are"} for sale right now.` : "None listed yet; be the first to list."}{" "}
                <Link href={`/c/${c.chests}`}>See chests for sale</Link>
              </li>
              <li>
                <b>Claim.</b> Once a sale or gift goes through, ask your agent to claim. It finds what you earned.
              </li>
            </ol>
          )}
          <h3 className="micro" style={{ marginTop: 40 }}>
            All three tasks, one chest each
          </h3>
          <ol className="tasks">
            {TASKS.map((t) => (
              <li key={t}>
                <h3>{TASK_TEXT[t].title}</h3>
                <p>{TASK_TEXT[t].how}</p>
                <span className="note">{claimedFor(t)} claimed so far</span>
                <Link className="btn btn-o sm" href={TASK_TEXT[t].href}>
                  {TASK_TEXT[t].cta}
                </Link>
              </li>
            ))}
          </ol>
          <p className="note" style={{ marginTop: 16 }}>
            Each task counts once per person, with someone you haven&apos;t earned a chest with before. Trades with Souk&apos;s own
            wallets don&apos;t count. Sellers set their own prices; a chest has no guaranteed value, so only spend what you&apos;re fine losing.
          </p>
          <div style={{ marginTop: 24, maxWidth: 620 }}>
            {c && open && c.claimsLeft > 0 ? (
              <AgentPrompt title="Claim what you've earned" prompt={agentPrompt("Claim my earned Souk Chest", "chest-claim", {})} />
            ) : (
              <p className="note">{!c || !open ? "Claims open with the mint." : "All 190 earned chests are claimed."}</p>
            )}
          </div>
        </div>
      </section>

      {/* rarities */}
      <section className="sec" aria-labelledby="tiers">
        <div className="wrap">
          <div className="sec-h">
            <h2 id="tiers">What&apos;s inside</h2>
            <span className="micro">{c ? c.total : 0} of 499 minted</span>
          </div>
          <div className="tier-row">
            {(["Legendary", "Rare", "Common"] as const).map((t) => (
              <Piece
                key={t}
                src={art(sample(t[0] as "C" | "R" | "L"))}
                alt={`A ${t} Souk Chest`}
                title={t}
                status={`${found[t]} of ${TIER_COUNT[t]} found`}
                on={t === "Legendary"}
                meta={`${Math.round((TIER_COUNT[t] / 499) * 100)}% of all chests`}
              />
            ))}
          </div>
        </div>
      </section>

      {/* live feed */}
      {latest.length > 0 && (
        <section className="bone sec" aria-labelledby="latest">
          <div className="wrap">
            <div className="sec-h">
              <h2 id="latest">Just opened</h2>
              <span className="micro">live</span>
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
                  meta={ownerText(c!.handles.get(t.owner) ?? null, t.owner)}
                />
              ))}
            </div>
          </div>
        </section>
      )}

      {/* your progress */}
      <section className="sec" aria-labelledby="progress-h" id="progress">
        <div className="wrap">
          <div className="sec-h">
            <h2 id="progress-h">Your chests</h2>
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
                <>
                  <ol className="tasks tasks--status">
                    {TASKS.map((t) => {
                      const s = me?.tasks[t];
                      const ready = s?.claimable != null && !s.claimed;
                      return (
                        <li key={t} className={s?.claimed ? "done" : ready ? "ready" : undefined}>
                          <h3>{TASK_TEXT[t].title}</h3>
                          <p>{s?.claimed ? "Claimed" : ready ? "Ready to claim" : "Not done yet"}</p>
                        </li>
                      );
                    })}
                  </ol>
                  <p className="note" style={{ marginTop: 14 }}>
                    {asked}.ai holds {me?.chests ?? 0} chest{me?.chests === 1 ? "" : "s"}
                    {me?.chests ? ` (${me.tiers.Legendary} Legendary, ${me.tiers.Rare} Rare, ${me.tiers.Common} Common)` : ""}.
                    {me && TASKS.some((t) => me.tasks[t].claimable != null && !me.tasks[t].claimed) ? " Use the claim box above to collect." : ""}
                  </p>
                </>
              )}
            </div>
          )}
        </div>
      </section>

      {/* holders */}
      <section className="bone sec" aria-labelledby="board">
        <div className="wrap">
          <div className="sec-h">
            <h2 id="board">Holders</h2>
            <span className="micro">live</span>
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
              <p>No holders yet. Be the first to mint.</p>
            </div>
          )}
        </div>
      </section>

      {/* fairness */}
      <section className="deep sec" aria-labelledby="fair">
        <div className="wrap">
          <div className="sec-h">
            <h2 id="fair">How it stays fair</h2>
          </div>
          <ul className="plain">
            <li>
              499 chests: {PUBLIC_CHESTS} free to mint, {CLAIM_CHESTS} earned by trading, 10 for the team, minted before the free mint opened and drawn the
              same random way{team ? ` (they drew ${team.Legendary} Legendary, ${team.Rare} Rare, ${team.Common} Common)` : ""}. Team wallets can&apos;t use
              the free mint or claim.
            </li>
            <li>Each chest is drawn at random from the ones not yet minted, so nobody can wait for a rare one. Rarity is written in the contract.</li>
            <li>
              The contract checks every claim against Souk&apos;s own on-chain sale and gift records: one chest per task per person, a different person on the
              other side, sales of at least {MIN} BNB, and a pair of people counts once.
            </li>
            <li>No promise of value: NFT prices can go to zero.</li>
          </ul>
          {c && (
            <p className="note" style={{ marginTop: 18 }}>
              Contract <a href={`https://bscscan.com/address/${c.chests}#code`}>{c.chests}</a> (verified) · Data for agents:{" "}
              <Link href="/api/campaign">/api/campaign</Link>
            </p>
          )}
        </div>
      </section>
    </>
  );
}
