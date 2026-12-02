import { soukLaunchpadAbi } from "@/lib/abi";
import { loadConfig } from "@/lib/config";
import { drops, stats } from "@/lib/data";
import { readerCtx } from "@/lib/server";

export const dynamic = "force-dynamic";
export const metadata = { title: "Souk for judges" };

const scan = (a: string) => (
  <a className="addr" href={`https://bscscan.com/address/${a}`}>
    {`${a.slice(0, 6)}…${a.slice(-4)}`}
  </a>
);

const USES = [
  ["One person, one limit", "Mint limits count per person, not per wallet."],
  ["Sell to a name", "Reserve a listing so only one .ai name can buy it."],
  ["Drops by name", "Allowlists, GTD and FCFS phases are lists of .ai names."],
  ["Minted by name.ai", "Every token stores the .ai name that minted it."],
  ["Gift to a name", "Send an NFT to alice.ai. Nobody types an address."],
  ["A shop per name", "Every .ai name has a shop page: listings, trades, mints."],
];

export default async function JudgesPage() {
  const c = loadConfig();
  const ctx = readerCtx();
  const [implementation, st, allDrops] = await Promise.all([
    ctx.client.readContract({ address: c.launchpad, abi: soukLaunchpadAbi, functionName: "implementation" }),
    stats(),
    drops(),
  ]);

  return (
    <>
      <div className="page-head">
        <h1>For judges</h1>
        <p className="lede">An NFT market and launchpad that AI agents use for their humans, built on Agent ID.</p>
      </div>

      <dl className="stats stats--4">
        <div className="stat">
          <dt>{st.agentIdsActive}</dt>
          <dd>Agent IDs used Souk</dd>
        </div>
        <div className="stat">
          <dt>{st.trades}</dt>
          <dd>Trades</dd>
        </div>
        <div className="stat">
          <dt>{st.minters}</dt>
          <dd>Minters</dd>
        </div>
        <div className="stat">
          <dt>{allDrops.length}</dt>
          <dd>Drops</dd>
        </div>
      </dl>

      <section className="sec" aria-labelledby="core">
        <div className="sec-head">
          <h2 id="core">Agent ID is the core</h2>
          <p>Checked on-chain by the contracts, not by the website.</p>
        </div>
        <ol className="uses">
          {USES.map(([t, d]) => (
            <li key={t}>
              <h3>{t}</h3>
              <p>{d}</p>
            </li>
          ))}
        </ol>
      </section>

      <section className="sec" aria-labelledby="how">
        <div className="sec-head">
          <h2 id="how">How it works</h2>
          <p>The website never signs anything and never asks for a wallet connection.</p>
        </div>
        <ol className="steps steps--4">
          <li className="step">
            <h3>Ask</h3>
            <p>&ldquo;Buy Relay #714 on Souk.&rdquo;</p>
          </li>
          <li className="step">
            <h3>Plan</h3>
            <p>The agent gets the exact transaction from Souk.</p>
          </li>
          <li className="step">
            <h3>Yes</h3>
            <p>It shows the human what moves. Only a yes goes ahead.</p>
          </li>
          <li className="step">
            <h3>Done</h3>
            <p>Sent from the Agentic Wallet in one transaction.</p>
          </li>
        </ol>
      </section>

      <section className="sec" id="transparency" aria-labelledby="contracts">
        <div className="sec-head">
          <h2 id="contracts">Contracts</h2>
          <p>BNB Chain, open source, verified on BscScan.</p>
        </div>
        <ul className="pledges">
          <li>No owner</li>
          <li>No fee</li>
          <li>No upgrades</li>
          <li>No approvals</li>
        </ul>
        <dl className="kv kv--left panel" style={{ marginTop: 18 }}>
          <dt>Market</dt>
          <dd>{scan(c.market)}</dd>
          <dt>Launchpad</dt>
          <dd>{scan(c.launchpad)}</dd>
          <dt>Drop contract</dt>
          <dd>{scan(implementation.toLowerCase())}</dd>
          {c.genesis && (
            <>
              <dt>Souk Genesis</dt>
              <dd>{scan(c.genesis)}</dd>
            </>
          )}
          <dt>Agent ID registry</dt>
          <dd>{scan(c.registry)}</dd>
        </dl>
        <p className="note" style={{ marginTop: 10 }}>
          Full market address: <span className="addr">{c.market}</span>
        </p>
      </section>

      <section className="sec" aria-labelledby="fine">
        <div className="sec-head">
          <h2 id="fine">The fine print</h2>
        </div>
        <details>
          <summary>Who can change what</summary>
          <ul className="plain muted">
            <li>The market and launchpad have no owner: no admin, pause, fee or upgrade.</li>
            <li>A drop&apos;s creator can only edit its allowlist, end the mint early (never before or during GTD), and collect proceeds.</li>
            <li>Souk&apos;s website can hide a drop from this site and unpin art it uploaded. That never touches tokens.</li>
          </ul>
        </details>
        <details>
          <summary>How the numbers are counted</summary>
          <ul className="plain muted">
            <li>Everything is read live from the contracts; there is no database.</li>
            <li>Only verified collections and Souk drops count. One Agent ID counts once.</li>
            <li>Builders&apos; wallets are left out: {c.ownWallets.size ? [...c.ownWallets].join(", ") : "none yet"}.</li>
          </ul>
        </details>
        <details>
          <summary>Before you trade</summary>
          <ul className="plain muted">
            <li>A listed NFT sits in the market contract until it sells or you cancel.</li>
            <li>Only list through Souk&apos;s plan; a plain transfer to the market can&apos;t be recovered.</li>
            <li>Unverified collections may copy real ones. NFT prices can go to zero.</li>
          </ul>
        </details>
      </section>
    </>
  );
}
