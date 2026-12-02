import Link from "next/link";
import { notFound } from "next/navigation";
import { AgentPrompt } from "@/components/AgentPrompt";
import { AiName } from "@/components/AiName";
import { CollectionMark } from "@/components/CollectionMark";
import { ListingCard } from "@/components/ListingCard";
import { EscrowNote } from "@/components/RiskNote";
import { collectionFloor } from "@/lib/chain";
import { ago, bnb, byCollection, collectionLabel, handleOf, isContract, isHidden, listings, offers, parseCollection, sales } from "@/lib/data";
import { agentPrompt, promptSubject } from "@/lib/prompts";
import { timeLeft } from "@/lib/dropStatus";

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
  // rendered per request (force-dynamic), so reading the clock here is intended
  // eslint-disable-next-line react-hooks/purity
  const nowSec = BigInt(Math.floor(Date.now() / 1000));
  const open = allOffers.filter((o) => o.collection === c && !o.expired);
  const sold = allSales.filter((s) => s.collection === c);
  const name = label?.name ?? "Unverified collection";
  const subject = promptSubject(label, c);
  const volume = sold.reduce((v, s) => v + s.price, 0n);

  return (
    <>
      <Link className="back" href="/market">
        Back to the market
      </Link>
      <div className="page-head">
        <div className="stack">
          <h1>{name}</h1>
          <CollectionMark label={label} />
        </div>
        <p className="note">
          Contract <a className="addr" href={`https://bscscan.com/address/${c}`}>{c}</a>
        </p>
      </div>

      <dl className="stats stats--4">
        <div className="stat">
          <dt>{floor === null ? "None" : bnb(floor).replace(" BNB", "")}</dt>
          <dd>Cheapest listing{floor !== null && <small>in BNB</small>}</dd>
        </div>
        <div className="stat">
          <dt>{here.length}</dt>
          <dd>Listed on Souk</dd>
        </div>
        <div className="stat">
          <dt>{sold.length}</dt>
          <dd>Sold on Souk</dd>
        </div>
        <div className="stat">
          <dt>{bnb(volume).replace(" BNB", "")}</dt>
          <dd>
            Volume<small>BNB, recent sales</small>
          </dd>
        </div>
      </dl>

      <section className="sec" style={{ marginTop: 40 }} aria-labelledby="listed">
        <h2 id="listed" className="sr">
          Listings
        </h2>
        {here.length ? (
          <div className="grid">
            {here.map((l) => (
              <ListingCard key={`${l.tokenId}`} listing={l} />
            ))}
          </div>
        ) : (
          <p className="empty">No listings in this collection yet.</p>
        )}
        <div style={{ marginTop: 14 }}>
          <EscrowNote />
        </div>
      </section>

      <section className="sec jg" aria-label="Actions">
        <AgentPrompt
          title="List one of your NFTs from this collection"
          prompt={agentPrompt(`List my NFT #TOKEN_ID from ${subject} for PRICE BNB`, "list", { collection: c, tokenId: "TOKEN_ID", price: "PRICE" })}
          fields={[
            { token: "TOKEN_ID", label: "Token number", hint: "714", kind: "int" },
            { token: "PRICE", label: "Price in BNB", hint: "0.02", kind: "bnb" },
          ]}
        />
        <AgentPrompt
          title="Offer on any NFT in this collection"
          prompt={agentPrompt(`Offer AMOUNT BNB for any NFT from ${subject}, valid for 7 days`, "collection-offer", { collection: c, amount: "AMOUNT", days: "7" })}
          fields={[{ token: "AMOUNT", label: "Your offer in BNB", hint: "0.01", kind: "bnb" }]}
        />
      </section>

      <section className="sec" aria-labelledby="offers">
        <div className="sec-head">
          <h2 id="offers">Open offers</h2>
          <p>BNB held by the market until an offer is accepted, cancelled or expires.</p>
        </div>
        {open.length ? (
          <div className="table-wrap">
            <table className="ledger">
              <thead>
                <tr>
                  <th>For</th>
                  <th>From</th>
                  <th className="num">Amount</th>
                  <th>Expires in</th>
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
                        <td className="num">{timeLeft(o.expiry, nowSec)}</td>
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
      </section>

      <section className="sec" aria-labelledby="sold">
        <div className="sec-head">
          <h2 id="sold">Sales</h2>
        </div>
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
                {sold.slice(0, 20).map((s, i) => (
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
    </>
  );
}
