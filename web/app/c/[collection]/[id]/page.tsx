import Link from "next/link";
import { notFound } from "next/navigation";
import { formatEther } from "viem";
import { AgentPrompt } from "@/components/AgentPrompt";
import { AiName } from "@/components/AiName";
import { CollectionMark } from "@/components/CollectionMark";
import { Piece } from "@/components/Piece";
import { Tabs } from "@/components/Tabs";
import { ago, bnb, collectionLabel, handleOf, isContract, isHidden, listings, meta, offers, ownerOf, parseCollection, sales, short } from "@/lib/data";
import { timeLeft } from "@/lib/dropStatus";
import { agentPrompt, promptSubject } from "@/lib/prompts";
import { collectionOkx } from "@/lib/okx";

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
  // a top collection whose token has no image of its own (or whose metadata server is down) shows its OKX cover
  const fallback = !m?.image && label?.kind === "verified" ? ((await collectionOkx(c))?.image ?? null) : null;
  const colName = label?.name ?? "Unverified collection";
  const name = `${colName} #${id}`;
  // instruction text never carries creator-written names: verified names, or the address
  const subject = `${promptSubject(label, c)} #${id}`;
  const holder = listing ? listing.seller : owner;
  const holderName = await handleOf(holder);
  // rendered per request (force-dynamic), so reading the clock here is intended
  // eslint-disable-next-line react-hooks/purity
  const nowSec = BigInt(Math.floor(Date.now() / 1000));
  const open = allOffers.filter((o) => o.collection === c && !o.expired && (o.anyToken || o.tokenId === id)).sort((a, b) => (a.amount > b.amount ? -1 : 1));
  const history = allSales.filter((s) => s.collection === c && s.tokenId === id);
  const base = { collection: c, tokenId: id.toString() };
  const reserved = !!listing && listing.reservedFor !== ZERO;
  const [offerRows, historyRows] = await Promise.all([
    Promise.all(open.map(async (o) => ({ o, maker: await handleOf(o.maker) }))),
    Promise.all(history.map(async (s) => ({ s, from: await handleOf(s.seller), to: await handleOf(s.buyer) }))),
  ]);

  const actions = [
    listing
      ? {
          id: "buy",
          label: "Buy",
          body: (
            <>
              <AgentPrompt title={<>Buy it for {bnb(listing.price)}</>} prompt={agentPrompt(`Buy ${subject} for ${bnb(listing.price)}`, "buy", { ...base, price: formatEther(listing.price) })} />
              {reserved && <p className="note" style={{ marginTop: 10 }}>Reserved: only one .ai name chosen by the seller can buy it.</p>}
            </>
          ),
        }
      : {
          id: "list",
          label: "List it",
          body: (
            <>
              <AgentPrompt
                prompt={agentPrompt(`List my ${subject} for PRICE BNB`, "list", { ...base, price: "PRICE" })}
                fields={[{ token: "PRICE", label: "Price, BNB", hint: "0.02", kind: "bnb" }]}
              />
            </>
          ),
        },
    {
      id: "offer",
      label: "Make an offer",
      body: (
        <AgentPrompt
          prompt={agentPrompt(`Offer AMOUNT BNB for ${subject}, valid for DAYS days`, "offer", { ...base, amount: "AMOUNT", days: "DAYS" })}
          fields={[
            { token: "AMOUNT", label: "Your offer, BNB", hint: "0.01", kind: "bnb" },
            { token: "DAYS", label: "Valid for, days", hint: "7", kind: "int" },
          ]}
        />
      ),
    },
    ...(!listing
      ? [
          {
            id: "gift",
            label: "Gift to a .ai name",
            body: (
              <>
                <AgentPrompt
                  prompt={agentPrompt(`Give my ${subject} to NAME.ai as a gift`, "gift", { ...base, to: "NAME" })}
                  fields={[{ token: "NAME", label: "Their .ai name", hint: "alice", kind: "name" }]}
                />
                <p className="note" style={{ marginTop: 10 }}>
                  Souk looks up who owns the name on-chain and sends it straight to them. A gift can&apos;t be undone.
                </p>
              </>
            ),
          },
        ]
      : []),
    ...(open.length
      ? [
          {
            id: "accept",
            label: "Accept an offer",
            body: (
              <AgentPrompt
                title="Owner only"
                prompt={agentPrompt(`Accept offer #OFFER_ID for ${subject}`, "accept", { offerId: "OFFER_ID", tokenId: id.toString() })}
                fields={[{ token: "OFFER_ID", label: "Offer no., from Activity", hint: String(open[0].id), kind: "int" }]}
              />
            ),
          },
        ]
      : []),
  ];

  return (
    <>
      <section className="wrap item">
        <Piece
          src={m?.image ?? fallback}
          alt={name}
          eager
          title={
            <>
              {colName} <i>#{id.toString()}</i>
            </>
          }
          status={listing ? "Listed" : "Not listed"}
          on={!!listing}
          meta={`#${id} · ${short(c)} · BNB Chain`}
        />
        <div>
          <Link className="back" href={`/c/${c}`}>
            {colName}
          </Link>
          <h1>{name}</h1>
          <p className="sub">
            {listing ? "Listed by" : "Owned by"} <AiName handle={holderName} address={holder} />
          </p>
          <div style={{ marginTop: 12 }}>
            <CollectionMark label={label} />
          </div>
          <div className="facts">
            <div>
              <span className="micro">Price</span>
              <div className="v">{listing ? bnb(listing.price) : "Not listed"}</div>
            </div>
            <div>
              <span className="micro">Best offer</span>
              <div className="v">{open[0] ? bnb(open[0].amount) : "None"}</div>
            </div>
            <div>
              <span className="micro">Last sale</span>
              <div className="v">{history[0] ? bnb(history[0].price) : "None"}</div>
            </div>
          </div>

          <div id="act">
            <Tabs label="What to do" tabs={actions} />
          </div>

          <h2 className="h3" style={{ margin: "40px 0 10px" }}>
            Activity
          </h2>
          {offerRows.length || historyRows.length ? (
            <div className="table-wrap">
              <table className="tbl">
                <tbody>
                  {offerRows.map(({ o, maker }) => (
                    <tr key={`o${o.id}`}>
                      <td>
                        <span className="micro">{`Offer #${o.id}`}</span>
                      </td>
                      <td className="num">{bnb(o.amount)}</td>
                      <td>
                        <AiName handle={maker} address={o.maker} />
                      </td>
                      <td>{o.anyToken ? "Any token" : "This token"}</td>
                      <td className="num">{timeLeft(o.expiry, nowSec)}</td>
                    </tr>
                  ))}
                  {historyRows.map(({ s, from, to }, i) => (
                    <tr key={`s${i}`}>
                      <td>
                        <span className="micro">{s.viaOffer ? "Offer taken" : "Sold"}</span>
                      </td>
                      <td className="num">{bnb(s.price)}</td>
                      <td>
                        <AiName handle={from} address={s.seller} /> → <AiName handle={to} address={s.buyer} />
                      </td>
                      <td />
                      <td className="num">{ago(s.time)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="note">No offers or sales on Souk yet.</p>
          )}

          <div className="more">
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
              <dl className="kv" style={{ marginTop: 10 }}>
                <dt>Address</dt>
                <dd>
                  <a className="addr" href={`https://bscscan.com/token/${c}?a=${id}`}>
                    {c}
                  </a>
                </dd>
                <dt>Token</dt>
                <dd>{id.toString()}</dd>
                <dt>Standard</dt>
                <dd>ERC-721 on BNB Chain</dd>
              </dl>
            </details>
          </div>
        </div>
      </section>

      {listing && (
        <div className="sticky-buy">
          <b>{bnb(listing.price)}</b>
          <a className="btn btn-a" href="#act">
            Buy with your agent
          </a>
        </div>
      )}
    </>
  );
}
