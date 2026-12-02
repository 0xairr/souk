import Link from "next/link";
import { notFound } from "next/navigation";
import { AgentPrompt } from "@/components/AgentPrompt";
import { NftImage } from "@/components/NftImage";
import { AiName } from "@/components/AiName";
import { EscrowNote } from "@/components/RiskNote";
import { CollectionMark } from "@/components/CollectionMark";
import { ago, bnb, collectionLabel, handleOf, isContract, isHidden, listings, meta, offers, ownerOf, parseCollection, sales } from "@/lib/data";
import { formatEther } from "viem";
import { agentPrompt, promptSubject } from "@/lib/prompts";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ collection: string; id: string }> }) {
  const p = await params;
  const c = parseCollection(p.collection);
  const label = c ? await collectionLabel(c) : null;
  return { title: `${label?.name ?? "Unverified collection"} #${p.id} on Souk` };
}

export default async function ItemPage({ params }: { params: Promise<{ collection: string; id: string }> }) {
  const p = await params;
  const c = parseCollection(p.collection);
  if (!c || isHidden(c) || !/^\d{1,78}$/.test(p.id)) notFound();
  const id = BigInt(p.id);
  const [label, allListings, allOffers, allSales, owner] = await Promise.all([
    collectionLabel(c),
    listings(),
    offers(),
    sales(),
    ownerOf(c, id),
  ]);
  if (!owner || !(await isContract(c))) notFound();
  const listing = allListings.find((l) => l.collection === c && l.tokenId === id);
  const m = label ? await meta(c, id) : null;
  const name = `${label?.name ?? "Unverified collection"} #${id}`;
  // instruction text never carries creator-written names: verified names, or the address
  const subject = `${promptSubject(label, c)} #${id}`;
  const holder = listing ? listing.seller : owner;
  const holderName = await handleOf(holder);
  const open = allOffers.filter((o) => o.collection === c && !o.expired && (o.anyToken || o.tokenId === id));
  const history = allSales.filter((s) => s.collection === c && s.tokenId === id);
  const params_ = { collection: c, tokenId: id.toString() };

  return (
    <section className="section">
      <div className="item">
        <NftImage src={m?.image ?? null} alt={name} size="large" />
        <div className="stack">
          <h1>{name}</h1>
          <CollectionMark label={label} />
          <dl className="facts">
            <dt>{listing ? "Listed by" : "Owner"}</dt>
            <dd>
              <AiName handle={holderName} address={holder} />
            </dd>
            <dt>Price</dt>
            <dd>{listing ? <span className="price-big">{bnb(listing.price)}</span> : "Not listed"}</dd>
            <dt>Collection</dt>
            <dd>
              <Link href={`/c/${c}`}>{label?.name ?? c}</Link>
            </dd>
          </dl>
          {listing ? (
            <AgentPrompt title="Buy it" prompt={agentPrompt(`Buy ${subject} for ${bnb(listing.price)}`, "buy", { ...params_, price: formatEther(listing.price) })} />
          ) : (
            <AgentPrompt
              title="Own it? List it"
              prompt={agentPrompt(`List my ${subject} for PRICE BNB`, "list", { ...params_, price: "PRICE" })}
              fields={[{ token: "PRICE", label: "Price in BNB", hint: "0.02", kind: "bnb" }]}
            />
          )}
          {!listing && (
            <AgentPrompt
              title="Own it? Give it to a .ai name"
              prompt={agentPrompt(`Give my ${subject} to NAME.ai as a gift`, "gift", { ...params_, to: "NAME" })}
              fields={[{ token: "NAME", label: "Their .ai name", hint: "alice", kind: "name" }]}
            />
          )}
          <AgentPrompt
            title="Make an offer"
            prompt={agentPrompt(`Offer AMOUNT BNB for ${subject}, valid for 7 days`, "offer", { ...params_, amount: "AMOUNT", days: "7" })}
            fields={[{ token: "AMOUNT", label: "Your offer in BNB", hint: "0.01", kind: "bnb" }]}
          />
          <EscrowNote />
          {m?.attributes.length ? (
            <dl className="facts">
              {m.attributes.map((a, i) => (
                <div key={i} style={{ display: "contents" }}>
                  <dt>{a.trait_type}</dt>
                  <dd>{String(a.value)}</dd>
                </div>
              ))}
            </dl>
          ) : null}
        </div>
      </div>

      <h2 style={{ marginTop: "2.5rem", marginBottom: "1rem" }}>Offers</h2>
      {open.length ? (
        <div className="stack">
          <div className="table-wrap">
            <table className="ledger">
              <thead>
                <tr>
                  <th>From</th>
                  <th className="num">Amount</th>
                  <th>Covers</th>
                  <th>Offer</th>
                </tr>
              </thead>
              <tbody>
                {await Promise.all(
                  open.map(async (o) => {
                    const maker = await handleOf(o.maker);
                    return (
                      <tr key={`${o.id}`}>
                        <td>
                          <AiName handle={maker} address={o.maker} />
                        </td>
                        <td className="num">{bnb(o.amount)}</td>
                        <td>{o.anyToken ? "Any token in the collection" : "This token"}</td>
                        <td>{`#${o.id}`}</td>
                      </tr>
                    );
                  }),
                )}
              </tbody>
            </table>
          </div>
          <AgentPrompt
            title="Accept an offer (owner only)"
            prompt={agentPrompt(`Accept offer #OFFER_ID for ${subject}`, "accept", { offerId: "OFFER_ID", tokenId: id.toString() })}
            fields={[{ token: "OFFER_ID", label: "Offer number", hint: "from the table", kind: "int" }]}
          />
        </div>
      ) : (
        <p className="empty">No open offers for this token.</p>
      )}

      <h2 style={{ marginTop: "2.5rem", marginBottom: "1rem" }}>History on Souk</h2>
      {history.length ? (
        <div className="table-wrap">
          <table className="ledger">
            <thead>
              <tr>
                <th>From</th>
                <th>To</th>
                <th className="num">Price</th>
                <th>How</th>
                <th>When</th>
              </tr>
            </thead>
            <tbody>
              {await Promise.all(
                history.map(async (s, i) => {
                  const [from, to] = await Promise.all([handleOf(s.seller), handleOf(s.buyer)]);
                  return (
                    <tr key={i}>
                      <td>
                        <AiName handle={from} address={s.seller} />
                      </td>
                      <td>
                        <AiName handle={to} address={s.buyer} />
                      </td>
                      <td className="num">{bnb(s.price)}</td>
                      <td>{s.viaOffer ? "Offer accepted" : "Bought"}</td>
                      <td>{ago(s.time)}</td>
                    </tr>
                  );
                }),
              )}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="empty">Not traded on Souk yet.</p>
      )}
    </section>
  );
}
