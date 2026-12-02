import Link from "next/link";
import { notFound } from "next/navigation";
import { AgentPrompt } from "@/components/AgentPrompt";
import { AiName } from "@/components/AiName";
import { NftImage } from "@/components/NftImage";
import { bnb, dropMinters, dropPhases, drops, parseCollection } from "@/lib/data";
import { dropDeadline, dropStatus, phaseLabel, when } from "@/lib/dropStatus";
import { Clock } from "@/components/Countdown";
import { displayUri } from "@/lib/media";
import { agentPrompt } from "@/lib/prompts";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ address: string }> }) {
  const a = parseCollection((await params).address);
  const d = a ? (await drops()).find((x) => x.address === a) : undefined;
  return { title: d ? `${d.name}, a Souk drop` : "Souk drop" };
}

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
  // The summary describes the phase that is open now (before anything opens: the first phase).
  const shownIdx = sched.current.started ? sched.current.index : 0;
  const shownPhase = shownIdx < sched.phases.length ? sched.phases[shownIdx] : undefined;
  const shown = shownPhase
    ? {
        label: phaseLabel(shownPhase.kind),
        price: shownPhase.price,
        per: shownPhase.perPerson,
        who: `Only the ${shownPhase.names} on the ${phaseLabel(shownPhase.kind)} list`,
      }
    : {
        label: sched.phases.length ? "Main mint" : "",
        price: drop.price,
        per: drop.perPerson,
        who: drop.allowlistOnly ? "Only those on the creator's allowlist" : "Any Agent ID holder",
      };
  const tag = (t: string) => (shown.label ? `${t} (${shown.label})` : t);
  const pct = Math.min(100, Math.round((drop.totalMinted / drop.maxSupply) * 100));
  const isGenesis = address === process.env.SOUK_GENESIS?.toLowerCase();

  return (
    <>
      <Link className="back" href="/drops">
        All drops
      </Link>
      <div className="item">
        <div className="art-wrap">
          <NftImage src={displayUri(drop.perTokenImage ? `${drop.image}1${drop.imageExt}` : drop.image)} alt={drop.name} size="large" eager />
          <div className="glass">
            <span>
              <small>{deadline ? deadline.label : "Status"}</small>
              <b>{deadline ? <Clock to={Number(deadline.at)} now={Number(now)} /> : st.label}</b>
            </span>
            <span>
              <small>{tag("Price")}</small>
              <b className="num">{shown.price === 0n ? "Free" : bnb(shown.price)}</b>
            </span>
          </div>
        </div>
        <aside className="box">
          <span className={`tag ${st.kind === "live" ? "tag--live" : st.kind === "soon" ? "" : "tag--ended"}`}>{st.label}</span>
          <h1>{drop.name}</h1>
          <div className="row">
            <span className="muted">Souk drop by</span>
            <AiName handle={drop.creatorHandle} avatar />
          </div>
          {drop.description && <p className="muted" style={{ margin: 0 }}>{drop.description}</p>}
          <div className="price">
            <b>{shown.price === 0n ? "Free" : bnb(shown.price)}</b>
            <span>
              {tag("Price")}, {shown.per} per person
            </span>
          </div>
          <div>
            <div className="prog" role="progressbar" aria-label="Minted" aria-valuemin={0} aria-valuemax={drop.maxSupply} aria-valuenow={drop.totalMinted}>
              <i style={{ width: `${pct}%` }} />
            </div>
            <div className="prog-l">
              <span>{`${drop.totalMinted.toLocaleString("en")} of ${drop.maxSupply.toLocaleString("en")} minted`}</span>
              <span>{pct}%</span>
            </div>
          </div>
          <AgentPrompt
            title="Mint with your agent"
            prompt={agentPrompt(isGenesis ? "Mint 1 Souk Genesis (Souk's own drop)" : `Mint 1 from the Souk drop at ${address}`, "mint", { drop: address, qty: "1" })}
          />
          <dl className="kv">
            <dt>{tag("Who can mint")}</dt>
            <dd>{shown.who}</dd>
            {drop.end !== 0n && (
              <>
                <dt>Ends</dt>
                <dd>{when(drop.end)}</dd>
              </>
            )}
            <dt>Contract</dt>
            <dd>
              <a className="addr" href={`https://bscscan.com/address/${address}`}>
                {address}
              </a>
            </dd>
          </dl>
          <p className="note">Price, supply, limits and phases can never change. The creator can end the mint early, but never before or during a GTD phase.</p>
        </aside>
      </div>

      {sched.phases.length > 0 && (
        <section className="sec" aria-labelledby="phases">
          <div className="sec-head">
            <h2 id="phases">Phases</h2>
            <p>
              Each phase counts its own limit, so one .ai name on every list can mint up to{" "}
              {sched.phases.reduce((n, ph) => n + ph.perPerson, 0) + drop.perPerson} in total.
            </p>
          </div>
          <div className="table-wrap">
            <table className="ledger">
              <thead>
                <tr>
                  <th>Phase</th>
                  <th>Opens</th>
                  <th>Who can mint</th>
                  <th className="num">Price</th>
                  <th className="num">Per person</th>
                </tr>
              </thead>
              <tbody>
                {[
                  ...sched.phases.map((ph, i) => ({
                    i,
                    name: phaseLabel(ph.kind),
                    start: ph.start,
                    who: `${ph.names} on the list${ph.kind === 1 ? ", each guaranteed" : ", while supply lasts"}`,
                    price: ph.price,
                    per: ph.perPerson,
                  })),
                  { i: sched.phases.length, name: "Main mint", start: drop.start, who: drop.allowlistOnly ? "The creator's allowlist" : "Any Agent ID holder", price: drop.price, per: drop.perPerson },
                ].map((r) => (
                  <tr key={r.i}>
                    <td>
                      {r.name}
                      {sched.current.started && sched.current.index === r.i ? <strong> (open now)</strong> : null}
                    </td>
                    <td>{when(r.start)}</td>
                    <td>{r.who}</td>
                    <td className="num">{r.price === 0n ? "Free" : bnb(r.price)}</td>
                    <td className="num">{r.per}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      <section className="sec" aria-labelledby="minted">
        <div className="sec-head">
          <h2 id="minted">Minted by</h2>
          <p>Every token records the .ai name that minted it, on-chain.</p>
        </div>
        {minters.length ? (
          <ol className="chips">
            {minters.map((h, i) => (
              <li key={i}>
                <span>
                  {`#${i + 1}`}&nbsp;
                  <AiName handle={h} />
                </span>
              </li>
            ))}
          </ol>
        ) : (
          <p className="empty">Nobody has minted yet.</p>
        )}
        <p style={{ marginTop: 24 }}>
          <Link className="btn btn--out" href="/create">
            Launch your own drop
          </Link>
        </p>
      </section>
    </>
  );
}
