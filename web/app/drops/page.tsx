import Link from "next/link";
import { Rings } from "@/components/Countdown";
import { Meter } from "@/components/Meter";
import { Piece } from "@/components/Piece";
import { bnb, campaign, dropPhases, listedDrops } from "@/lib/data";
import { PUBLIC_CHESTS } from "@/lib/campaign";
import { CHEST_ART_CID, CHEST_TIERS } from "@/lib/chestTiers";
import { dropDeadline, dropStatus } from "@/lib/dropStatus";
import { displayUri } from "@/lib/media";

export const dynamic = "force-dynamic";
export const metadata = { title: "Souk drops" };

const WORD = { live: "Live", soon: "Soon", soldout: "Sold out", ended: "Ended" } as const;

export default async function DropsPage() {
  const [listed, chests] = await Promise.all([listedDrops(), campaign()]);
  const all = listed.slice().reverse(); // newest first
  const scheds = await Promise.all(all.map((d) => dropPhases(d.address)));
  // rendered per request (force-dynamic), so reading the clock here is intended
  // eslint-disable-next-line react-hooks/purity
  const now = BigInt(Math.floor(Date.now() / 1000));

  return (
    <>
      <section className="wrap page-h">
        <div className="row">
          <div>
            <h1>Drops</h1>
            <p className="sub">Only Agent ID holders can mint, one person at a time.</p>
          </div>
          <Link className="btn btn-a" href="/create">
            Launch a drop
          </Link>
        </div>
      </section>

      <section className="wrap" style={{ paddingBottom: "clamp(56px,7vw,96px)" }}>
        {chests && (
          <article className="dcard">
            <Piece
              href="/campaign"
              src={`/api/img/${CHEST_ART_CID}/${CHEST_TIERS.indexOf("L") + 1}.svg`}
              alt="Souk Chests"
              title="Souk Chests"
              status={chests.publicCount >= PUBLIC_CHESTS ? "Sold out" : now >= chests.start ? "Live" : "Soon"}
              on={now >= chests.start && chests.publicCount < PUBLIC_CHESTS}
              meta="by Souk"
            />
            <div>
              <span className={`st ${chests.publicCount >= PUBLIC_CHESTS ? "" : now >= chests.start ? "live" : "soon"}`}>
                {chests.publicCount >= PUBLIC_CHESTS ? "Free mint sold out" : now >= chests.start ? "Minting now" : "Opening soon"}
              </span>
              <h2>
                <Link href="/campaign">Souk Chests</Link>
              </h2>
              <p className="sub">One free mystery chest per Agent ID, plus more for trading on Souk. Common, Rare or Legendary.</p>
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
                  <span className="micro">Per person</span>
                  <div className="v">1</div>
                </div>
              </div>
              {now < chests.start && <Rings to={Number(chests.start)} now={Number(now)} label="Opens in" />}
              <Meter minted={chests.publicCount} max={PUBLIC_CHESTS} />
              <div className="ctas" style={{ marginTop: 20 }}>
                <Link className={`btn ${now >= chests.start ? "btn-a" : "btn-o"}`} href="/campaign">
                  {now >= chests.start ? "Mint free" : "See Souk Chests"}
                </Link>
              </div>
            </div>
          </article>
        )}
        {all.length ? (
          all.map((d, i) => {
            const st = dropStatus(d, scheds[i], now);
            const dl = dropDeadline(d, scheds[i], now);
            const img = displayUri(d.perTokenImage ? `${d.image}1${d.imageExt}` : d.image);
            const href = `/drops/${d.address}`;
            const phases = scheds[i].phases;
            return (
              <article key={d.address} className="dcard">
                <Piece href={href} src={img} alt={d.name} title={d.name} status={WORD[st.kind]} on={st.kind === "live"} meta={`by ${d.creatorHandle}.ai`} />
                <div>
                  <span className={`st ${st.kind === "live" ? "live" : st.kind === "soon" ? "soon" : ""}`}>{st.label}</span>
                  <h2>
                    <Link href={href}>{d.name}</Link>
                  </h2>
                  <div className="facts">
                    <div>
                      <span className="micro">Price</span>
                      <div className="v">{d.price === 0n ? "Free" : bnb(d.price)}</div>
                    </div>
                    <div>
                      <span className="micro">Supply</span>
                      <div className="v">{d.maxSupply.toLocaleString("en")}</div>
                    </div>
                    <div>
                      <span className="micro">Per person</span>
                      <div className="v">{d.perPerson}</div>
                    </div>
                  </div>
                  {phases.length > 0 && <p className="note" style={{ marginTop: 10 }}>{phases.length === 2 ? "GTD and FCFS phases first" : `${phases[0].kind === 1 ? "GTD" : "FCFS"} phase first`}</p>}
                  {dl && <Rings to={Number(dl.at)} now={Number(now)} label={dl.label} />}
                  <Meter minted={d.totalMinted} max={d.maxSupply} />
                  <div className="ctas" style={{ marginTop: 20 }}>
                    <Link className={`btn ${st.kind === "live" ? "btn-a" : "btn-o"}`} href={href}>
                      {st.kind === "live" ? "Mint" : "See the drop"}
                    </Link>
                  </div>
                </div>
              </article>
            );
          })
        ) : chests ? null : (
          <div className="empty">
            <div>
              <h3>No drops yet</h3>
              <p>Launch the first one. Only Agent ID holders can mint it.</p>
            </div>
            <Link className="btn btn-a" href="/create">
              Launch a drop
            </Link>
          </div>
        )}
      </section>

      <section className="bone sec" aria-labelledby="gets">
        <div className="wrap">
          <div className="sec-h">
            <h2 id="gets">
              What a drop <em>gets</em>
            </h2>
          </div>
          <ol className="steps">
            <li>
              <h3>Per person</h3>
              <p>Limits count per Agent ID, not per wallet.</p>
            </li>
            <li>
              <h3>Name lists</h3>
              <p>Allowlists, GTD and FCFS take .ai names or wallets.</p>
            </li>
            <li>
              <h3>Signed by name</h3>
              <p>Each token stores its minter&apos;s .ai name.</p>
            </li>
          </ol>
        </div>
      </section>
    </>
  );
}
