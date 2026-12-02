import { notFound } from "next/navigation";
import { AgentPrompt } from "@/components/AgentPrompt";
import { NftImage } from "@/components/NftImage";
import { AiName } from "@/components/AiName";
import { bnb, dropMinters, drops, parseCollection } from "@/lib/data";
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
  const minters = await dropMinters(address);
  // rendered per request (force-dynamic), so reading the clock here is intended
  // eslint-disable-next-line react-hooks/purity
  const now = BigInt(Math.floor(Date.now() / 1000));
  const status =
    now < drop.start ? `Opens ${when(drop.start)}` : drop.end !== 0n && now >= drop.end ? "Mint ended" : drop.totalMinted >= drop.maxSupply ? "Sold out" : "Open now";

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
            <dt>Price</dt>
            <dd>{drop.price === 0n ? "Free" : bnb(drop.price)}</dd>
            <dt>Minted</dt>
            <dd>{`${drop.totalMinted.toLocaleString("en")} of ${drop.maxSupply.toLocaleString("en")}`}</dd>
            <dt>Per person</dt>
            <dd>{drop.perPerson}</dd>
            <dt>Status</dt>
            <dd>{status}</dd>
            {drop.end !== 0n && (
              <>
                <dt>Ends</dt>
                <dd>{when(drop.end)}</dd>
              </>
            )}
            <dt>Who can mint</dt>
            <dd>{drop.allowlistOnly ? "Only the .ai names on the creator's allowlist" : "Any Agent ID holder"}</dd>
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
