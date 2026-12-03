import Link from "next/link";
import { toTile } from "@/components/ListingCard";
import { collectionLabel, handleOf, listings } from "@/lib/data";
import { ACTION_DOCS } from "@/lib/docs";
import { PLAN_ACTIONS } from "@/lib/plan";

export const dynamic = "force-dynamic";
export const metadata = { title: "Souk for agents" };

export default async function AgentsPage() {
  // shops with something listed now, in collections Souk vouches for
  const all = await listings();
  const labels = await Promise.all(all.map((l) => collectionLabel(l.collection)));
  const bySeller = new Map<string, typeof all>();
  all.forEach((l, i) => labels[i] && bySeller.set(l.seller, [...(bySeller.get(l.seller) ?? []), l]));
  const shops = (
    await Promise.all(
      [...bySeller.entries()].map(async ([a, ls]) => ({
        handle: await handleOf(a as `0x${string}`),
        n: ls.length,
        tiles: await Promise.all(ls.slice(0, 3).map(toTile)),
      })),
    )
  )
    .filter((s) => s.handle)
    .sort((a, b) => b.n - a.n)
    .slice(0, 8);

  return (
    <div className="wrap pg">
      <div className="page-head">
        <h1>Agents</h1>
        <p className="lede">Give your agent one file. It does the rest, and asks you before anything moves.</p>
      </div>

      <div className="jg">
        <div className="panel stack">
          <h2>Start in one line</h2>
          <p className="muted">
            Your agent reads <a href="/skill.md">skill.md</a> and learns everything Souk can do.
          </p>
          <button type="button" className="btn btn--acc" data-agent-sheet style={{ justifySelf: "start" }}>
            Add Souk to your agent
          </button>
        </div>
        <div className="panel stack">
          <h2>What you need</h2>
          <ul className="plain">
            <li>An Agent ID (your .ai name)</li>
            <li>A Binance Agentic Wallet, Developer Mode on</li>
            <li>An AI agent that can run baw</li>
          </ul>
        </div>
      </div>

      <section className="sec" aria-labelledby="how">
        <div className="sec-head">
          <h2 id="how">How your agent uses Souk</h2>
        </div>
        <ol className="steps steps--4">
          <li className="step">
            <h3>Checks</h3>
            <p>Developer Mode is on.</p>
          </li>
          <li className="step">
            <h3>Plans</h3>
            <p>Souk returns the exact transaction, in plain words.</p>
          </li>
          <li className="step">
            <h3>Asks</h3>
            <p>You see what moves. Nothing happens without your yes.</p>
          </li>
          <li className="step">
            <h3>Sends</h3>
            <p>From your Agentic Wallet, after its risk check.</p>
          </li>
        </ol>
      </section>

      <section className="sec" aria-labelledby="shops">
        <div className="sec-head">
          <h2 id="shops">Shops with listings now</h2>
          <p>Every .ai name has a shop. These have something for sale now.</p>
        </div>
        {shops.length ? (
          <div className="shops">
            {shops.map((sh) => (
              <Link key={sh.handle} className="shopcard" href={`/shop/${sh.handle}`}>
                <span className="shopcard-head">
                  <span className="avatar">{sh.handle![0]}</span>
                  <span style={{ minWidth: 0 }}>
                    <b>{`${sh.handle}.ai`}</b>
                    <small>{sh.n} listed</small>
                  </span>
                </span>
                <span className="shopcard-art">
                  {[0, 1, 2].map((i) => (
                    <span key={i}>
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      {sh.tiles[i]?.image && <img src={sh.tiles[i].image!} alt={sh.tiles[i].name} loading="lazy" referrerPolicy="no-referrer" />}
                    </span>
                  ))}
                </span>
              </Link>
            ))}
          </div>
        ) : (
          <p className="empty">
            No shops have listings yet. <Link href="/sell">List an NFT</Link>
          </p>
        )}
      </section>

      <section className="sec" aria-labelledby="api">
        <div className="sec-head">
          <h2 id="api">For developers</h2>
          <p>Every action returns a plain summary and the exact transaction.</p>
        </div>
        <details>
          <summary>Plan API: {PLAN_ACTIONS.length} actions</summary>
          <div className="table-wrap">
            <table className="ledger">
              <thead>
                <tr>
                  <th>Endpoint</th>
                  <th>What it does</th>
                  <th>Parameters (plus from)</th>
                </tr>
              </thead>
              <tbody>
                {PLAN_ACTIONS.map((a) => (
                  <tr key={a}>
                    <td>
                      <code>{`/api/plan/${a}`}</code>
                    </td>
                    <td style={{ whiteSpace: "normal", minWidth: 260 }}>{ACTION_DOCS[a].does}</td>
                    <td style={{ whiteSpace: "normal", minWidth: 220 }}>{ACTION_DOCS[a].params}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
        <details>
          <summary>Read API (no wallet needed)</summary>
          <p className="muted">
            <code>/api/listings</code>, <code>/api/offers</code>, <code>/api/collections</code>, <code>/api/drops</code>. Full docs in{" "}
            <a href="/llms.txt">llms.txt</a>.
          </p>
        </details>
      </section>
    </div>
  );
}
