import Link from "next/link";
import { notFound } from "next/navigation";
import { AgentPrompt } from "@/components/AgentPrompt";
import { ListingCard } from "@/components/ListingCard";
import { EscrowNote } from "@/components/RiskNote";
import { Verified } from "@/components/Verified";
import { collectionFloor } from "@/lib/chain";
import { ago, bnb, byCollection, collectionLabel, handleOf, listings, offers, parseCollection, sales, short } from "@/lib/data";
import { agentPrompt } from "@/lib/prompts";

export const dynamic = "force-dynamic";

export default async function CollectionPage({ params }: { params: Promise<{ collection: string }> }) {
  const c = parseCollection((await params).collection);
  if (!c) notFound();
  const [label, allListings, allOffers, allSales] = await Promise.all([collectionLabel(c), listings(), offers(), sales()]);
  const here = byCollection(allListings, c);
  const floor = collectionFloor(allListings, c);
  const open = allOffers.filter((o) => o.collection === c && !o.expired);
  const sold = allSales.filter((s) => s.collection === c).slice(0, 20);
  const name = label?.name ?? "Unverified collection";

  return (
    <section className="section">
      <div className="page-head">
        <h1>{name}</h1>
        {label ? (
          <Verified />
        ) : (
          <p className="unverified">Souk hasn&apos;t checked this collection. It could copy a real one; compare the address.</p>
        )}
        <p>
          Contract <a href={`https://bscscan.com/address/${c}`}>{c}</a>
        </p>
        <p>{floor === null ? "Nothing listed right now." : `Cheapest listing: ${bnb(floor)}. ${here.length} listed.`}</p>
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
          title={`List one of your ${name} NFTs`}
          prompt={agentPrompt(`List my ${name} #TOKEN_ID for PRICE BNB`, "list", { collection: c, tokenId: "TOKEN_ID", price: "PRICE" })}
        />
        <AgentPrompt
          title={`Offer on any ${name} NFT`}
          prompt={agentPrompt(`Offer AMOUNT BNB for any ${name} NFT, valid for 7 days`, "collection-offer", { collection: c, amount: "AMOUNT", days: "7" })}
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
                      <td>{maker ? `${maker}.ai` : short(o.maker)}</td>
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
