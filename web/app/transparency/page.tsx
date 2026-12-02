import { soukLaunchpadAbi } from "@/lib/abi";
import { readerCtx } from "@/lib/server";
import { loadConfig } from "@/lib/config";

export const dynamic = "force-dynamic";

const scan = (a: string) => <a href={`https://bscscan.com/address/${a}`}>{a}</a>;

export const metadata = { title: "Souk transparency" };

export default async function TransparencyPage() {
  const c = loadConfig();
  const ctx = readerCtx();
  const implementation = (await ctx.client.readContract({ address: c.launchpad, abi: soukLaunchpadAbi, functionName: "implementation" })).toLowerCase();

  return (
    <section className="section stack">
      <div className="page-head">
        <h1>Transparency</h1>
        <p className="lede">What Souk&apos;s contracts can and can&apos;t do, who can change what, and how the numbers on this site are counted.</p>
      </div>

      <h2>Contracts</h2>
      <p>All on BNB Chain (chain id 56), open source and verified on BscScan.</p>
      <dl className="facts">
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

      <h2>Who can change what</h2>
      <ul className="plain">
        <li>The market has no owner: no admin, pause, rescue, fee or upgrade. Nobody can move your listed NFT or your offer&apos;s BNB except through the trade rules.</li>
        <li>The launchpad has no owner and takes no fee.</li>
        <li>A drop&apos;s creator can only edit its allowlist, end the mint early, and send the proceeds to themselves. Price, supply, limits, art and text never change.</li>
        <li>Souk&apos;s website can remove uploaded art from its IPFS account and hide a drop from this site. That doesn&apos;t touch the contracts or anyone&apos;s tokens.</li>
        <li>The Agent ID registry is run by its operator, not by Souk. Souk trusts it to say who holds an Agent ID.</li>
      </ul>

      <h2>Before you trade</h2>
      <ul className="plain">
        <li>A listed NFT sits in the market contract, not your wallet, until it sells or you cancel. Projects that check &quot;do you hold this NFT&quot; won&apos;t see it meanwhile.</li>
        <li>Never send an NFT to the market with a plain transfer. Only the listing transaction from Souk&apos;s plan lists it; anything else can&apos;t be recovered.</li>
        <li>Only the checked hackathon collections are marked Verified. Souk drops show their creator&apos;s .ai name instead. Anything else may copy a real collection; compare the address.</li>
      </ul>

      <h2>How the numbers are counted</h2>
      <ul className="plain">
        <li>Every figure comes straight from the contracts on BNB Chain; there is no database.</li>
        <li>Trades and volume count only sales in verified collections and Souk drops, and leave out wallets run by Souk&apos;s builders.</li>
        <li>People are counted by Agent ID, so one person is counted once, however many times they trade or mint.</li>
        <li>
          Wallets run by Souk&apos;s builders, left out of every figure:{" "}
          {c.ownWallets.size ? [...c.ownWallets].join(", ") : "none yet (they are listed here once they exist)"}.
        </li>
      </ul>
    </section>
  );
}
