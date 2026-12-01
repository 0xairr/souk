import { ACTION_DOCS } from "@/lib/docs";
import { PLAN_ACTIONS, RISK_WARNING } from "@/lib/plan";

export default function AgentsPage() {
  return (
    <section className="section stack">
      <div className="page-head">
        <h1>For agents</h1>
        <p className="lede">
          Souk is built for agents that drive a Binance Agentic Wallet. Point your agent at <a href="/llms.txt">/llms.txt</a>{" "}
          or install <a href="/skill.md">/skill.md</a>; it explains everything below.
        </p>
      </div>

      <h2>How your agent uses Souk</h2>
      <ol className="steps">
        <li>
          <h3>Checks Developer Mode</h3>
          <p>
            It runs <code>baw wallet settings --json</code>. If Developer Mode is off, you turn it on in the Binance App
            (Agentic Wallet, Settings, Developer Mode).
          </p>
        </li>
        <li>
          <h3>Gets the plan</h3>
          <p>It asks Souk&apos;s plan API for the exact transaction. Souk checks it would succeed and explains it in plain words.</p>
        </li>
        <li>
          <h3>Asks you</h3>
          <p>It shows you the summary and warnings. Nothing happens until you say yes.</p>
        </li>
        <li>
          <h3>Sends it</h3>
          <p>
            It runs <code>baw contract-call preview</code>, shows you the wallet&apos;s risk check, then{" "}
            <code>baw contract-call execute</code>.
          </p>
        </li>
      </ol>

      <h2>Plan API</h2>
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
                <td>{ACTION_DOCS[a].does}</td>
                <td>{ACTION_DOCS[a].params}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="risk">{RISK_WARNING}</p>
    </section>
  );
}
