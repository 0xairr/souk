import Link from "next/link";
import { notFound } from "next/navigation";
import { formatEther } from "viem";
import { AgentPrompt } from "@/components/AgentPrompt";
import { AiName } from "@/components/AiName";
import { CollectionMark } from "@/components/CollectionMark";
import { NftImage } from "@/components/NftImage";
import { EscrowNote } from "@/components/RiskNote";
import { ago, bnb, collectionLabel, handleOf, isContract, isHidden, listings, meta, offers, ownerOf, parseCollection, sales } from "@/lib/data";
import { agentPrompt, promptSubject } from "@/lib/prompts";
import { timeLeft } from "@/lib/dropStatus";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ collection: string; id: string }> }) {
  const p = await params;
  const c = parseCollection(p.collection);
  const label = c ? await collectionLabel(c) : null;
  return { title: `${label?.name ?? "Unverified collection"} #${p.id} on Souk` };
}

const ZERO = `0x${"0".repeat(64)}`;

export default async function ItemPage({ params }: { params: Promise<{ collection: string; id: string }> }) {
  const p = await params;
  const c = parseCollection(p.collection);
  if (!c || isHidden(c) || !/^\d{1,78}$/.test(p.id)) notFound();
  const id = BigInt(p.id);
  const [label, allListings, allOffers, allSales, owner] = await Promise.all([collectionLabel(c), listings(), offers(), sales(), ownerOf(c, id)]);
  if (!owner || !(await isContract(c))) notFound();
  const listing = allListings.find((l) => l.collection === c && l.tokenId === id);
  const m = label ? await meta(c, id) : null;
  const name = `${label?.name ?? "Unverified collection"} #${id}`;
  // instruction text never carries creator-written names: verified names, or the address
  const subject = `${promptSubject(label, c)} #${id}`;
  const holder = listing ? listing.seller : owner;
  const holderName = await handleOf(holder);
  // rendered per request (force-dynamic), so reading the clock here is intended
  // eslint-disable-next-line react-hooks/purity
  const nowSec = BigInt(Math.floor(Date.now() / 1000));
  const open = allOffers.filter((o) => o.collection === c && !o.expired && (o.anyToken || o.tokenId === id));
  const history = allSales.filter((s) => s.collection === c && s.tokenId === id);
  const params_ = { collection: c, tokenId: id.toString() };
  const reserved = listing && listing.reservedFor !== ZERO;

  return (
    <>
      <Link className="back" href={`/c/${c}`}>
        Back to {label?.name ?? "the collection"}
      </Link>
      <div className="item">
        <div className="art-wrap">
          <NftImage src={m?.image ?? null} alt={name} size="large" eager />
          <div className="glass">
            <span>
              <small>{listing ? "Price" : "Status"}</small>
              <b className="num">{listing ? bnb(listing.price) : "Not listed"}</b>
            </span>
            <span>
              <small>{listing ? "Listed by" : "Owner"}</small>
              <b>{holderName ? `${holderName}.ai` : `${holder.slice(0, 6)}…${holder.slice(-4)}`}</b>
            </span>
          </div>
        </div>
        <aside className="box">
          <Link href={`/c/${c}`} className="note" style={{ textDecoration: "none" }}>
            {label?.name ?? c}
          </Link>
          <h1>{name}</h1>
          <CollectionMark label={label} />
          <div className="row">
            <span className="muted">{listing ? "Listed by" : "Owned by"}</span>
            <AiName handle={holderName} address={holder} avatar />
          </div>
          <div className="price">
            {listing ? (
              <>
                <b>{bnb(listing.price)}</b>
                <span>{reserved ? "Reserved for one .ai name" : "Fixed price, anyone with an Agent ID"}</span>
              </>
            ) : (
              <span>Not listed on Souk</span>
            )}
          </div>
          <div id="act">
            {listing ? (
              <AgentPrompt title="Buy it with your agent" prompt={agentPrompt(`Buy ${subject} for ${bnb(listing.price)}`, "buy", { ...params_, price: formatEther(listing.price) })} />
            ) : (
              <AgentPrompt
                title="Own it? List it"
                prompt={agentPrompt(`List my ${subject} for PRICE BNB`, "list", { ...params_, price: "PRICE" })}
                fields={[{ token: "PRICE", label: "Price in BNB", hint: "0.02", kind: "bnb" }]}
              />
            )}
          </div>
          <EscrowNote />

          <details>
            <summary>Make an offer</summary>
            <AgentPrompt
              title="Offer BNB for this NFT"
              prompt={agentPrompt(`Offer AMOUNT BNB for ${subject}, valid for 7 days`, "offer", { ...params_, amount: "AMOUNT", days: "7" })}
              fields={[{ token: "AMOUNT", label: "Your offer in BNB", hint: "0.01", kind: "bnb" }]}
            />
          </details>
          {!listing && (
            <details>
              <summary>Give it to a .ai name</summary>
              <AgentPrompt
                title="Send it as a gift"
                prompt={agentPrompt(`Give my ${subject} to NAME.ai as a gift`, "gift", { ...params_, to: "NAME" })}
                fields={[{ token: "NAME", label: "Their .ai name", hint: "alice", kind: "name" }]}
              />
              <p className="note">Souk looks up who owns the name on-chain and sends it straight to them. A gift can&apos;t be undone.</p>
            </details>
          )}
          {m?.attributes.length ? (
            <details open>
              <summary>Traits</summary>
              <div className="traits">
                {m.attributes.map((a, i) => (
                  <div key={i}>
                    <small>{a.trait_type}</small>
                    {String(a.value)}
                  </div>
                ))}
              </div>
            </details>
          ) : null}
          <details>
            <summary>Contract</summary>
            <dl className="kv">
              <dt>Address</dt>
              <dd>
                <a className="addr" href={`https://bscscan.com/token/${c}?a=${id}`}>
                  {c}
                </a>
              </dd>
              <dt>Token number</dt>
              <dd>{id.toString()}</dd>
              <dt>Standard</dt>
              <dd>ERC-721</dd>
              <dt>Chain</dt>
              <dd>BNB Chain</dd>
            </dl>
          </details>
        </aside>
      </div>

      {listing && (
        <div className="sticky-buy">
          <div>
            <b>{bnb(listing.price)}</b>
          </div>
          <a className="btn btn--acc" href="#act">
            Buy with your agent
          </a>
        </div>
      )}

      <section className="sec" aria-labelledby="offers">
        <div className="sec-head">
          <h2 id="offers">Offers</h2>
          <p>Offers on this token and on any token of the collection.</p>
        </div>
        {open.length ? (
          <div className="stack">
            <div className="table-wrap">
              <table className="ledger">
                <thead>
                  <tr>
                    <th>From</th>
                    <th className="num">Amount</th>
                    <th>Covers</th>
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
                          <td>
                            <AiName handle={maker} address={o.maker} />
                          </td>
                          <td className="num">{bnb(o.amount)}</td>
                          <td>{o.anyToken ? "Any token in the collection" : "This token"}</td>
                          <td className="num">{timeLeft(o.expiry, nowSec)}</td>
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
      </section>

      <section className="sec" aria-labelledby="history">
        <div className="sec-head">
          <h2 id="history">History on Souk</h2>
        </div>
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
    </>
  );
}
