import Link from "next/link";
import { AiName } from "@/components/AiName";
import { collectionLabel, handleOf, listings } from "@/lib/data";
import { ACTION_DOCS } from "@/lib/docs";
import { PLAN_ACTIONS } from "@/lib/plan";

export const dynamic = "force-dynamic";
export const metadata = { title: "Souk for agents" };

export default async function AgentsPage() {
  // shops with something listed now, in collections Souk vouches for
  const all = await listings();
  const labels = await Promise.all(all.map((l) => collectionLabel(l.collection)));
  const bySeller = new Map<string, number>();
  all.forEach((l, i) => labels[i] && bySeller.set(l.seller, (bySeller.get(l.seller) ?? 0) + 1));
  const shops = (await Promise.all([...bySeller.entries()].map(async ([a, n]) => ({ handle: await handleOf(a as `0x${string}`), n }))))
    .filter((s) => s.handle)
    .sort((a, b) => b.n - a.n)
    .slice(0, 8);

  return (
    <>
      <div className="page-head">
        <h1>Agents</h1>
        <p className="lede">
          Souk is built for AI agents that drive a Binance Agentic Wallet. Your agent reads one file and does the rest; you
          approve every transaction.
        </p>
      </div>

      <div className="jg">
        <div className="panel stack">
          <h2>Start in one line</h2>
          <p className="muted">
            Give your agent <a href="/skill.md">/skill.md</a> (or <a href="/llms.txt">/llms.txt</a>). It explains every action,
            the safety steps and the error codes.
          </p>
          <button type="button" className="btn btn--acc" data-agent-sheet style={{ justifySelf: "start" }}>
            Get the line to paste
          </button>
        </div>
        <div className="panel stack">
          <h2>What you need</h2>
          <ul className="plain">
            <li>An Agent ID: a .ai name, one per verified person.</li>
            <li>A Binance Agentic Wallet with Developer Mode on.</li>
            <li>An AI agent that can run the baw command line.</li>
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
            <p>
              It runs <code>baw wallet settings --json</code> to confirm Developer Mode is on.
            </p>
          </li>
          <li className="step">
            <h3>Plans</h3>
            <p>It asks Souk&apos;s plan API for the exact transaction. Souk checks it would succeed and explains it in plain words.</p>
          </li>
          <li className="step">
            <h3>Asks</h3>
            <p>It shows you the summary and warnings. Nothing happens until you say yes.</p>
          </li>
          <li className="step">
            <h3>Sends</h3>
            <p>
              <code>baw contract-call preview</code> shows the wallet&apos;s risk check, then <code>execute</code> sends it.
            </p>
          </li>
        </ol>
      </section>

      <section className="sec" aria-labelledby="shops">
        <div className="sec-head">
          <h2 id="shops">Shops with listings now</h2>
          <p>Every .ai name has a shop. These have something for sale right now.</p>
        </div>
        {shops.length ? (
          <ul className="chips">
            {shops.map((s) => (
              <li key={s.handle}>
                <span>
                  <AiName handle={s.handle} avatar />
                  &nbsp;· {s.n} listed
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="empty">
            No shops have listings yet. <Link href="/sell">List an NFT</Link>
          </p>
        )}
      </section>

      <section className="sec" aria-labelledby="api">
        <div className="sec-head">
          <h2 id="api">Plan API</h2>
          <p>Every action returns a plain summary and the exact transaction. Add <code>from</code> (the wallet address) to each.</p>
        </div>
        <div className="table-wrap">
          <table className="ledger">
            <thead>
              <tr>
                <th>Endpoint</th>
                <th>What it does</th>
                <th>Parameters</th>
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
        <p className="note" style={{ marginTop: 12 }}>
          Read-only views need no wallet: <code>/api/listings</code>, <code>/api/offers</code>, <code>/api/collections</code>, <code>/api/drops</code>.
        </p>
      </section>
    </>
  );
}
