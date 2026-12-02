import { soukLaunchpadAbi } from "@/lib/abi";
import { loadConfig } from "@/lib/config";
import { readerCtx } from "@/lib/server";

export const dynamic = "force-dynamic";
export const metadata = { title: "Souk for judges: how it works and what it can do" };

const scan = (a: string) => (
  <a className="addr" href={`https://bscscan.com/address/${a}`}>
    {a}
  </a>
);

export default async function JudgesPage() {
  const c = loadConfig();
  const ctx = readerCtx();
  const implementation = (await ctx.client.readContract({ address: c.launchpad, abi: soukLaunchpadAbi, functionName: "implementation" })).toLowerCase();

  return (
    <>
      <div className="page-head">
        <h1>For judges</h1>
        <p className="lede">What Souk is, how it uses Agent ID, what its contracts can and can&apos;t do, and how every number on this site is counted.</p>
      </div>

      <div className="jg">
        <div className="jcard">
          <h3>The problem</h3>
          <p>
            Agentic Wallets have no browser wallet or WalletConnect, so an Agent ID holder&apos;s agent can&apos;t use an ordinary NFT
            market. And a market that only sees wallets can&apos;t tell one person from fifty.
          </p>
        </div>
        <div className="jcard">
          <h3>Souk</h3>
          <p>
            An NFT market and launchpad built for agents. The agent asks Souk for the exact transaction, shows it to its
            human, and sends it with <code>baw contract-call</code> after a yes. Only Agent ID holders can trade or mint.
          </p>
        </div>
      </div>

      <section className="sec" aria-labelledby="agentid">
        <div className="sec-head">
          <h2 id="agentid">How Agent ID is used</h2>
          <p>Checked on-chain by the contracts, not by the website.</p>
        </div>
        <div className="jg">
          <div className="jcard">
            <h3>One person, one limit</h3>
            <p>Mint limits and trade counts are per Agent ID, so &ldquo;one per person&rdquo; really means one per person.</p>
          </div>
          <div className="jcard">
            <h3>Sell to a name</h3>
            <p>A listing can be reserved for one .ai name; only that name&apos;s owner can buy it.</p>
          </div>
          <div className="jcard">
            <h3>Drops by name</h3>
            <p>Allowlists, guaranteed (GTD) and first-come (FCFS) phases are lists of .ai names, checked at mint.</p>
          </div>
          <div className="jcard">
            <h3>Minted by name.ai</h3>
            <p>Every drop token stores the .ai name that minted it and shows it in its on-chain metadata.</p>
          </div>
          <div className="jcard">
            <h3>Gift to a name</h3>
            <p>Send an NFT to alice.ai: the market looks up the name in the registry itself, so nobody handles an address.</p>
          </div>
          <div className="jcard">
            <h3>Shops by name</h3>
            <p>Every .ai name has a shop page with its listings, trades, mints and drops, read from the chain.</p>
          </div>
        </div>
      </section>

      <section className="sec" aria-labelledby="flow">
        <div className="sec-head">
          <h2 id="flow">How a trade flows</h2>
        </div>
        <ol className="flow">
          <li>Your agent</li>
          <li>skill.md</li>
          <li>Plan API</li>
          <li>baw contract-call</li>
          <li>Souk contracts</li>
        </ol>
        <p className="muted">The website never signs anything, never asks for a wallet connection, and never sees keys or pairing codes.</p>
      </section>

      <section className="sec" id="transparency" aria-labelledby="contracts">
        <div className="sec-head">
          <h2 id="contracts">Contracts</h2>
          <p>All on BNB Chain (chain id 56), open source and verified on BscScan.</p>
        </div>
        <dl className="kv kv--left panel">
          <dt>Market</dt>
          <dd>{scan(c.market)}</dd>
          <dt>Launchpad</dt>
          <dd>{scan(c.launchpad)}</dd>
          <dt>Drop contract (every drop is a copy)</dt>
          <dd>{scan(implementation)}</dd>
          {c.genesis && (
            <>
              <dt>Souk Genesis</dt>
              <dd>{scan(c.genesis)}</dd>
            </>
          )}
          <dt>Agent ID registry</dt>
          <dd>{scan(c.registry)}</dd>
        </dl>
      </section>

      <section className="sec jg" aria-label="Powers and numbers">
        <div className="jcard">
          <h3>Who can change what</h3>
          <ul className="plain muted">
            <li>The market has no owner: no admin, pause, rescue, fee or upgrade. Nobody can move a listed NFT or an offer&apos;s BNB except through the trade rules.</li>
            <li>The launchpad has no owner and takes no fee.</li>
            <li>A drop&apos;s creator can only edit its allowlist, end the mint early (never before or during GTD), and send the proceeds to themselves. Price, supply, limits, phases, art and text never change.</li>
            <li>Souk&apos;s website can remove uploaded art from its IPFS account and hide a drop from this site. That doesn&apos;t touch the contracts or anyone&apos;s tokens.</li>
            <li>The Agent ID registry is run by its operator, not by Souk.</li>
          </ul>
        </div>
        <div className="jcard">
          <h3>How the numbers are counted</h3>
          <ul className="plain muted">
            <li>Every figure comes straight from the contracts on BNB Chain; there is no database.</li>
            <li>Trades and volume count only verified collections and Souk drops, and leave out wallets run by Souk&apos;s builders.</li>
            <li>People are counted by Agent ID, so one person counts once however often they trade or mint.</li>
            <li>
              Builders&apos; wallets, left out of every figure:{" "}
              {c.ownWallets.size ? [...c.ownWallets].join(", ") : "none yet (they are listed here once they exist)"}.
            </li>
          </ul>
        </div>
      </section>

      <section className="sec" aria-labelledby="before">
        <div className="sec-head">
          <h2 id="before">Before you trade</h2>
        </div>
        <ul className="plain muted">
          <li>A listed NFT sits in the market contract, not your wallet, until it sells or you cancel. Projects that check &ldquo;do you hold this NFT&rdquo; won&apos;t see it meanwhile.</li>
          <li>Never send an NFT to the market with a plain transfer. Only the listing transaction from Souk&apos;s plan lists it; anything else can&apos;t be recovered.</li>
          <li>Only the checked hackathon collections are marked Verified. Souk drops show their creator&apos;s .ai name. Anything else may copy a real collection; compare the address.</li>
          <li>NFT prices can go to zero. Souk promises no returns and gives no investment advice.</li>
        </ul>
      </section>
    </>
  );
}
