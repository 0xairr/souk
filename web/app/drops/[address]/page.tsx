import Link from "next/link";
import { notFound } from "next/navigation";
import { AgentPrompt } from "@/components/AgentPrompt";
import { AiName } from "@/components/AiName";
import { Clock } from "@/components/Countdown";
import { Meter } from "@/components/Meter";
import { Piece } from "@/components/Piece";
import { bnb, dropMinters, dropPhases, drops, parseCollection, short } from "@/lib/data";
import { dropDeadline, dropStatus, phaseLabel, when } from "@/lib/dropStatus";
import { displayUri } from "@/lib/media";
import { agentPrompt } from "@/lib/prompts";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ address: string }> }) {
  const a = parseCollection((await params).address);
  const d = a ? (await drops()).find((x) => x.address === a) : undefined;
  return { title: d ? `${d.name}, a Souk drop` : "Souk drop" };
}

const WORD = { live: "Live", soon: "Soon", soldout: "Sold out", ended: "Ended" } as const;

export default async function DropPage({ params }: { params: Promise<{ address: string }> }) {
  const address = parseCollection((await params).address);
  if (!address) notFound();
  const drop = (await drops()).find((d) => d.address === address); // hidden drops are not in this list
  if (!drop) notFound();
  const [minters, sched] = await Promise.all([dropMinters(address), dropPhases(address)]);
  // rendered per request (force-dynamic), so reading the clock here is intended
  // eslint-disable-next-line react-hooks/purity
  const now = BigInt(Math.floor(Date.now() / 1000));
  const st = dropStatus(drop, sched, now);
  const deadline = dropDeadline(drop, sched, now);
  // The facts describe the phase that is open now (before anything opens: the first phase).
  const shownIdx = sched.current.started ? sched.current.index : 0;
  const shownPhase = shownIdx < sched.phases.length ? sched.phases[shownIdx] : undefined;
  const shown = shownPhase
    ? { label: phaseLabel(shownPhase.kind), price: shownPhase.price, per: shownPhase.perPerson }
    : { label: sched.phases.length ? "Main mint" : "", price: drop.price, per: drop.perPerson };
  const tag = (t: string) => (shown.label ? `${t}, ${shown.label}` : t);
  const isGenesis = address === process.env.SOUK_GENESIS?.toLowerCase();
  const rows = [
    ...sched.phases.map((ph, i) => ({
      i,
      name: phaseLabel(ph.kind),
      start: ph.start,
      who: `${ph.names} on the list${ph.kind === 1 ? ", each guaranteed" : ", while supply lasts"}`,
      price: ph.price,
      per: ph.perPerson,
    })),
    { i: sched.phases.length, name: "Main mint", start: drop.start, who: drop.allowlistOnly ? "The creator's allowlist" : "Any Agent ID holder", price: drop.price, per: drop.perPerson },
  ];
  const openNow = (i: number) => st.kind === "live" && sched.current.started && sched.current.index === i;
  const isPast = (i: number) => sched.current.started && i < sched.current.index;

  return (
    <section className="wrap item">
      <Piece
        src={displayUri(drop.perTokenImage ? `${drop.image}1${drop.imageExt}` : drop.image)}
        alt={drop.name}
        eager
        title={drop.name}
        status={WORD[st.kind]}
        on={st.kind === "live"}
        meta={`by ${drop.creatorHandle}.ai · Souk drop · BNB Chain`}
      />
      <div>
        <Link className="back" href="/drops">
          Drops
        </Link>
        <div>
          <span className={`st ${st.kind === "live" ? "live" : st.kind === "soon" ? "soon" : ""}`}>{st.label}</span>
        </div>
        <h1 style={{ marginTop: 12 }}>{drop.name}</h1>
        <p className="sub">
          By <AiName handle={drop.creatorHandle} />. Only Agent ID holders can mint.
        </p>
        {drop.description && <p className="sub">{drop.description}</p>}
        <div className="facts">
          <div>
            <span className="micro">{tag("Price")}</span>
            <div className="v">{shown.price === 0n ? "Free" : bnb(shown.price)}</div>
          </div>
          <div>
            <span className="micro">Supply</span>
            <div className="v">{drop.maxSupply.toLocaleString("en")}</div>
          </div>
          <div>
            <span className="micro">Per person</span>
            <div className="v">{shown.per}</div>
          </div>
        </div>
        {drop.reserve > 0 && (
          <p className="note" style={{ marginBottom: 14 }}>
            {`${drop.reserve.toLocaleString("en")} reserved by the creator (${drop.reserveMinted.toLocaleString("en")} minted so far). The public mint can't use them: ${(drop.maxSupply - drop.reserve).toLocaleString("en")} are for everyone else.`}
          </p>
        )}
        {deadline && (
          <>
            <div className="micro">{deadline.label}</div>
            <div style={{ marginTop: 8 }}>
              <Clock to={Number(deadline.at)} now={Number(now)} />
            </div>
          </>
        )}
        <Meter minted={drop.totalMinted} max={drop.maxSupply} />

        {sched.phases.length > 0 && (
          <>
            <ol className="phases">
              {rows.map((r) => (
                <li key={r.i} className={isPast(r.i) ? "done" : undefined}>
                  <b>{r.name}</b>
                  <span>
                    {r.who}. {r.price === 0n ? "Free" : bnb(r.price)}, {r.per} per person.
                  </span>
                  <span className={openNow(r.i) ? "now" : "note"}>{openNow(r.i) ? "Open now" : isPast(r.i) ? "Ended" : when(r.start)}</span>
                </li>
              ))}
            </ol>
            <p className="note" style={{ marginTop: 10 }}>
              Each phase counts its own limit, so one .ai name on every list can mint up to {sched.phases.reduce((n, ph) => n + ph.perPerson, 0) + drop.perPerson} in total.
            </p>
          </>
        )}

        <div style={{ marginTop: 28 }}>
          {st.kind === "soldout" || st.kind === "ended" ? (
            <div className="empty">
              <div>
                <h3>{st.kind === "soldout" ? "Sold out" : "Mint ended"}</h3>
                <p>Find one on the market instead.</p>
              </div>
              <Link className="btn btn-o" href={`/c/${address}`}>
                See the collection
              </Link>
            </div>
          ) : (
            <AgentPrompt
              title={st.kind === "live" ? "Mint with your agent" : "Mint when it opens"}
              prompt={agentPrompt(isGenesis ? "Mint 1 Souk Genesis (Souk's own drop)" : `Mint 1 from the Souk drop at ${address}`, "mint", { drop: address, qty: "1" })}
            />
          )}
        </div>

        <h2 className="h3" style={{ margin: "40px 0 10px" }}>
          Minted by
        </h2>
        {minters.length ? (
          <ol className="chips">
            {minters.map((h, i) => (
              <li key={i}>
                {`#${i + 1}`}&nbsp;
                <AiName handle={h} />
              </li>
            ))}
          </ol>
        ) : (
          <p className="note">Nobody has minted yet. Every token records the .ai name that minted it.</p>
        )}

        <div className="more">
          <details>
            <summary>Rules and contract</summary>
            <dl className="kv" style={{ marginTop: 10 }}>
              {drop.end !== 0n && (
                <>
                  <dt>Ends</dt>
                  <dd>{when(drop.end)}</dd>
                </>
              )}
              <dt>Contract</dt>
              <dd>
                <a className="addr" href={`https://bscscan.com/address/${address}`}>
                  {short(address)}
                </a>
              </dd>
            </dl>
            <p className="note" style={{ marginTop: 10 }}>
              Price, supply, limits, phases and the reserve can never change. The creator can end the mint early, but never before or during a GTD phase.{" "}
              {drop.revealable ? (drop.revealed ? "The art was revealed and is now locked." : "The creator can swap the art once (a reveal); after that it is locked.") : "The art can never change."}
            </p>
          </details>
          <Link className="btn btn-o" href="/create">
            Launch your own drop
          </Link>
        </div>
      </div>
    </section>
  );
}
