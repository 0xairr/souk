import Link from "next/link";
import { bnb, dropPhases, drops } from "@/lib/data";
import { dropDeadline, dropStatus } from "@/lib/dropStatus";
import { Rings } from "@/components/Countdown";
import { displayUri } from "@/lib/media";

export const dynamic = "force-dynamic";
export const metadata = { title: "Souk drops" };

export default async function DropsPage() {
  const all = (await drops()).slice().reverse(); // newest first
  const scheds = await Promise.all(all.map((d) => dropPhases(d.address)));
  // rendered per request (force-dynamic), so reading the clock here is intended
  // eslint-disable-next-line react-hooks/purity
  const now = BigInt(Math.floor(Date.now() / 1000));

  return (
    <>
      <div className="page-head">
        <h1>Drops</h1>
        <div className="stack" style={{ justifyItems: "start" }}>
          <p className="lede">
            NFT collections launched on Souk. Only Agent ID holders can mint, so one per person really is one per person, and
            every token records the .ai name that minted it.
          </p>
          <Link className="btn btn--acc" href="/create">
            Launch a drop
          </Link>
        </div>
      </div>
      {all.length ? (
        <div className="drops">
          {all.map((d, i) => {
            const st = dropStatus(d, scheds[i], now);
            const pct = Math.min(100, Math.round((d.totalMinted / d.maxSupply) * 100));
            const dl = dropDeadline(d, scheds[i], now);
            const img = displayUri(d.perTokenImage ? `${d.image}1${d.imageExt}` : d.image);
            return (
              <Link key={d.address} className="dcard" href={`/drops/${d.address}`}>
                <span className="banner">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  {img && <img src={img} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" />}
                </span>
                <div className="dinfo">
                  <span className={`tag ${st.kind === "live" ? "tag--live" : st.kind === "soon" ? "" : "tag--ended"}`}>{st.label}</span>
                  <h3>{d.name}</h3>
                  <div className="meta">
                    <span>by {d.creatorHandle}.ai</span>
                    <span>{d.price === 0n ? "Free" : bnb(d.price)}</span>
                    <span>{d.perPerson} per person</span>
                    {scheds[i].phases.length > 0 && <span>{scheds[i].phases.length === 2 ? "GTD and FCFS phases" : `${scheds[i].phases[0].kind === 1 ? "GTD" : "FCFS"} phase`}</span>}
                  </div>
                  <div>
                    <div className="prog" role="progressbar" aria-label="Minted" aria-valuemin={0} aria-valuemax={d.maxSupply} aria-valuenow={d.totalMinted}>
                      <i style={{ width: `${pct}%` }} />
                    </div>
                    <div className="prog-l">
                      <span>{`${d.totalMinted.toLocaleString("en")} of ${d.maxSupply.toLocaleString("en")} minted`}</span>
                      <span>{pct}%</span>
                    </div>
                  </div>
                  {dl && <Rings to={Number(dl.at)} now={Number(now)} label={dl.label} />}
                </div>
              </Link>
            );
          })}
        </div>
      ) : (
        <div className="panel stack">
          <h2>No drops yet</h2>
          <Link className="btn btn--acc" href="/create" style={{ justifySelf: "start" }}>
            Launch the first one
          </Link>
        </div>
      )}
    </>
  );
}
