import { notFound } from "next/navigation";
import { AgentPrompt } from "@/components/AgentPrompt";
import { NftImage } from "@/components/NftImage";
import { AiName } from "@/components/AiName";
import { bnb, dropMinters, dropPhases, drops, parseCollection } from "@/lib/data";
import { displayUri } from "@/lib/media";
import { agentPrompt } from "@/lib/prompts";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ address: string }> }) {
  const a = parseCollection((await params).address);
  const d = a ? (await drops()).find((x) => x.address === a) : undefined;
  return { title: d ? `${d.name}, a Souk drop` : "Souk drop" };
}

const when = (t: bigint) => new Date(Number(t) * 1000).toUTCString().replace(" GMT", " UTC");

export default async function DropPage({ params }: { params: Promise<{ address: string }> }) {
  const address = parseCollection((await params).address);
  if (!address) notFound();
  const drop = (await drops()).find((d) => d.address === address); // hidden drops are not in this list
  if (!drop) notFound();
  const [minters, sched] = await Promise.all([dropMinters(address), dropPhases(address)]);
  const firstOpen = sched.phases.length ? sched.phases[0].start : drop.start;
  const phaseLabel = (kind: number) => (kind === 1 ? "GTD" : kind === 2 ? "FCFS" : "Main mint");
  // rendered per request (force-dynamic), so reading the clock here is intended
  // eslint-disable-next-line react-hooks/purity
  const now = BigInt(Math.floor(Date.now() / 1000));
  // The summary describes the phase that is open now (before anything opens: the first phase).
  const shownIdx = sched.current.started ? sched.current.index : 0;
  const shownPhase = shownIdx < sched.phases.length ? sched.phases[shownIdx] : undefined;
  const shown = shownPhase
    ? {
        label: phaseLabel(shownPhase.kind),
        price: shownPhase.price,
        per: shownPhase.perPerson,
        who: `Only the ${shownPhase.names} .ai name${shownPhase.names === 1 ? "" : "s"} on the ${phaseLabel(shownPhase.kind)} list`,
      }
    : {
        label: sched.phases.length ? "Main mint" : "",
        price: drop.price,
        per: drop.perPerson,
        who: drop.allowlistOnly ? "Only the .ai names on the creator's allowlist" : "Any Agent ID holder",
      };
  const tag = (t: string) => (shown.label ? `${t} (${shown.label})` : t);
  const status =
    now < firstOpen ? `Opens ${when(firstOpen)}` : drop.end !== 0n && now >= drop.end ? "Mint ended" : drop.totalMinted >= drop.maxSupply ? "Sold out" : `${phaseLabel(sched.current.kind)} is open now`;

  return (
    <section className="section">
      <div className="item">
        <NftImage src={displayUri(drop.perTokenImage ? `${drop.image}1${drop.imageExt}` : drop.image)} alt={drop.name} size="large" />
        <div className="stack">
          <h1>{drop.name}</h1>
          <p className="note">
            Souk drop by <AiName handle={drop.creatorHandle} />. Price, supply and limits can never change.
          </p>
          {drop.description && <p>{drop.description}</p>}
          <dl className="facts">
            <dt>{tag("Price")}</dt>
            <dd>{shown.price === 0n ? "Free" : bnb(shown.price)}</dd>
            <dt>Minted</dt>
            <dd>{`${drop.totalMinted.toLocaleString("en")} of ${drop.maxSupply.toLocaleString("en")}`}</dd>
            <dt>{tag("Per person")}</dt>
            <dd>{shown.per}</dd>
            <dt>Status</dt>
            <dd>{status}</dd>
            {drop.end !== 0n && (
              <>
                <dt>Ends</dt>
                <dd>{when(drop.end)}</dd>
              </>
            )}
            <dt>{tag("Who can mint")}</dt>
            <dd>{shown.who}</dd>
            <dt>Contract</dt>
            <dd>
              <a href={`https://bscscan.com/address/${address}`}>{address}</a>
            </dd>
          </dl>
          <AgentPrompt
            title="Mint"
            prompt={agentPrompt(
              address === process.env.SOUK_GENESIS?.toLowerCase() ? "Mint 1 Souk Genesis (Souk's own drop)" : `Mint 1 from the Souk drop at ${address}`,
              "mint",
              { drop: address, qty: "1" },
            )}
          />
        </div>
      </div>
      {sched.phases.length > 0 && (
        <>
          <h2 style={{ marginTop: "2.5rem", marginBottom: "1rem" }}>Phases</h2>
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
                    who: `${ph.names} listed .ai name${ph.names === 1 ? "" : "s"}${ph.kind === 1 ? ", each guaranteed" : ", while supply lasts"}`,
                    price: ph.price,
                    per: ph.perPerson,
                  })),
                  {
                    i: sched.phases.length,
                    name: "Main mint",
                    start: drop.start,
                    who: drop.allowlistOnly ? "The creator's allowlist" : "Any Agent ID holder",
                    price: drop.price,
                    per: drop.perPerson,
                  },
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
          <p className="note">
            Each phase counts its own limit, so one .ai name on every list can mint up to{" "}
            {sched.phases.reduce((n, ph) => n + ph.perPerson, 0) + drop.perPerson} in total.
          </p>
        </>
      )}

      <h2 style={{ marginTop: "2.5rem", marginBottom: "1rem" }}>Minted by</h2>
      {minters.length ? (
        <ol className="minters">
          {minters.map((h, i) => (
            <li key={i}>
              {`#${i + 1} `}
              <AiName handle={h} />
            </li>
          ))}
        </ol>
      ) : (
        <p className="empty">Nobody has minted yet.</p>
      )}
    </section>
  );
}
