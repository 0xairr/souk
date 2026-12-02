import Link from "next/link";
import { notFound } from "next/navigation";
import { AgentPrompt } from "@/components/AgentPrompt";
import { ListingCard } from "@/components/ListingCard";
import { AiName } from "@/components/AiName";
import { EscrowNote } from "@/components/RiskNote";
import { CollectionMark } from "@/components/CollectionMark";
import { collectionFloor } from "@/lib/chain";
import { ago, bnb, byCollection, collectionLabel, handleOf, isContract, isHidden, listings, offers, parseCollection, sales } from "@/lib/data";
import { agentPrompt, promptSubject } from "@/lib/prompts";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ collection: string }> }) {
  const c = parseCollection((await params).collection);
  const label = c ? await collectionLabel(c) : null;
  return { title: `${label?.name ?? "Unverified collection"} on Souk` };
}

export default async function CollectionPage({ params }: { params: Promise<{ collection: string }> }) {
  const c = parseCollection((await params).collection);
  if (!c || isHidden(c) || !(await isContract(c))) notFound();
  const [label, allListings, allOffers, allSales] = await Promise.all([collectionLabel(c), listings(), offers(), sales()]);
  const here = byCollection(allListings, c);
  const floor = collectionFloor(allListings, c);
  const open = allOffers.filter((o) => o.collection === c && !o.expired);
  const sold = allSales.filter((s) => s.collection === c).slice(0, 20);
  const name = label?.name ?? "Unverified collection";
  const subject = promptSubject(label, c);

  return (
    <section className="section">
      <div className="page-head">
        <h1>{name}</h1>
        <CollectionMark label={label} />
        <p>
          Contract <a className="addr" href={`https://bscscan.com/address/${c}`}>{c}</a>
        </p>
        {floor !== null && <p>{`Cheapest listing: ${bnb(floor)}. ${here.length} listed.`}</p>}
      </div>

      <div className="stack">
        {here.length ? (
          <div className="stalls">
            {here.map((l) => (
              <ListingCard key={`${l.tokenId}`} listing={l} />
            ))}
          </div>
        ) : (
          <p className="empty">No listings in this collection yet.</p>
        )}
        <EscrowNote />
        <AgentPrompt
          title="List one of your NFTs from this collection"
          prompt={agentPrompt(`List my NFT #TOKEN_ID from ${subject} for PRICE BNB`, "list", { collection: c, tokenId: "TOKEN_ID", price: "PRICE" })}
          fields={[{ token: "TOKEN_ID", label: "Token number", hint: "714", kind: "int" }, { token: "PRICE", label: "Price in BNB", hint: "0.02", kind: "bnb" }]}
        />
        <AgentPrompt
          title="Offer on any NFT in this collection"
          prompt={agentPrompt(`Offer AMOUNT BNB for any NFT from ${subject}, valid for 7 days`, "collection-offer", { collection: c, amount: "AMOUNT", days: "7" })}
          fields={[{ token: "AMOUNT", label: "Your offer in BNB", hint: "0.01", kind: "bnb" }]}
        />
      </div>

      <h2 style={{ marginTop: "2.5rem", marginBottom: "1rem" }}>Open offers</h2>
      {open.length ? (
        <div className="table-wrap">
          <table className="ledger">
            <thead>
              <tr>
                <th>For</th>
                <th>From</th>
                <th className="num">Amount</th>
                <th>Offer</th>
              </tr>
            </thead>
            <tbody>
              {await Promise.all(
                open.map(async (o) => {
                  const maker = await handleOf(o.maker);
                  return (
                    <tr key={`${o.id}`}>
                      <td>{o.anyToken ? "Any token" : <Link href={`/c/${c}/${o.tokenId}`}>{`#${o.tokenId}`}</Link>}</td>
                      <td>
                        <AiName handle={maker} address={o.maker} />
                      </td>
                      <td className="num">{bnb(o.amount)}</td>
                      <td>{`#${o.id}`}</td>
                    </tr>
                  );
                }),
              )}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="empty">No open offers.</p>
      )}

      <h2 style={{ marginTop: "2.5rem", marginBottom: "1rem" }}>Sales</h2>
      {sold.length ? (
        <div className="table-wrap">
          <table className="ledger">
            <thead>
              <tr>
                <th>Token</th>
                <th className="num">Price</th>
                <th>When</th>
              </tr>
            </thead>
            <tbody>
              {sold.map((s, i) => (
                <tr key={i}>
                  <td>
                    <Link href={`/c/${c}/${s.tokenId}`}>{`#${s.tokenId}`}</Link>
                  </td>
                  <td className="num">{bnb(s.price)}</td>
                  <td>{ago(s.time)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="empty">No sales in this collection yet.</p>
      )}
    </section>
  );
}
