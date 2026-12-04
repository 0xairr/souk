import Link from "next/link";
import { notFound } from "next/navigation";
import { AgentPrompt } from "@/components/AgentPrompt";
import { AiName } from "@/components/AiName";
import { CollectionMark } from "@/components/CollectionMark";
import { ListingCard } from "@/components/ListingCard";
import { NftImage } from "@/components/NftImage";
import { Tabs } from "@/components/Tabs";
import { ago, bnb, byCollection, collectionLabel, drops, handleOf, isContract, isHidden, listings, meta, offers, parseCollection, sales, short } from "@/lib/data";
import { timeLeft } from "@/lib/dropStatus";
import { displayUri } from "@/lib/media";
import { agentPrompt, promptSubject } from "@/lib/prompts";
import { collectionOkx, fmtBnb } from "@/lib/okx";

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
  const here = byCollection(allListings, c).sort((a, b) => (a.price < b.price ? -1 : a.price > b.price ? 1 : 0));
  // rendered per request (force-dynamic), so reading the clock here is intended
  // eslint-disable-next-line react-hooks/purity
  const nowSec = BigInt(Math.floor(Date.now() / 1000));
  const open = allOffers.filter((o) => o.collection === c && !o.expired);
  const sold = allSales.filter((s) => s.collection === c);
  const name = label?.name ?? "Unverified collection";
  const subject = promptSubject(label, c);
  const volume = sold.reduce((v, s) => v + s.price, 0n);
  // cover: a Souk drop's own art, else the cheapest listing, else token #1 (only for collections Souk can label)
  const drop = label?.kind === "drop" ? (await drops()).find((d) => d.address === c) : undefined;
  const cover = drop
    ? displayUri(drop.perTokenImage ? `${drop.image}1${drop.imageExt}` : drop.image)
    : label
      ? ((await meta(c, here[0]?.tokenId ?? 1n))?.image ?? null)
      : null;
  const ox = label?.kind === "verified" ? await collectionOkx(c) : null;

  const offerRows = await Promise.all(open.map(async (o) => ({ o, maker: await handleOf(o.maker) })));

  return (
    <>
      <section className="wrap page-h">
        <Link className="back" href="/market">
          Market
        </Link>
        <div className="c-head">
          <div className="frame">
            <div className="mat">
              <NftImage src={cover ?? ox?.image ?? null} alt={name} eager />
            </div>
          </div>
          <div>
            <CollectionMark label={label} />
            <h1 style={{ marginTop: 12 }}>{name}</h1>
            <p className="sub">
              <a className="lk" href={`https://bscscan.com/address/${c}`}>
                {short(c)}
              </a>{" "}
              · BNB Chain
              {ox && (
                <>
                  {" "}
                  ·{" "}
                  <a className="lk" href={ox.url} target="_blank" rel="noopener noreferrer">
                    View on OKX
                  </a>
                </>
              )}
            </p>
          </div>
        </div>
      </section>

      <section className="wrap" style={{ paddingBottom: 36 }}>
        <dl className={ox?.floorBnb ? "stats stats--4" : "stats"}>
          {ox?.floorBnb ? (
            <div>
              <dt>{fmtBnb(ox.floorBnb).replace(" BNB", "")}</dt>
              <dd>
                Floor on OKX<small>BNB{ox.owners ? `, ${ox.owners.toLocaleString("en")} owners` : ""}</small>
              </dd>
            </div>
          ) : null}
          <div>
            <dt>{here.length}</dt>
            <dd>Listed on Souk</dd>
          </div>
          <div>
            <dt>{sold.length}</dt>
            <dd>Sold</dd>
          </div>
          <div>
            <dt>{bnb(volume).replace(" BNB", "")}</dt>
            <dd>
              Volume<small>BNB, recent sales</small>
            </dd>
          </div>
        </dl>
      </section>

      <section className="wrap" style={{ paddingBottom: "clamp(56px,7vw,96px)" }}>
        <Tabs
          label="Collection"
          tabs={[
            {
              id: "list",
              label: `Listings · ${here.length}`,
              body: here.length ? (
                <>
                  <div className="grid">
                    {here.map((l) => (
                      <ListingCard key={`${l.tokenId}`} listing={l} />
                    ))}
                  </div>
                </>
              ) : (
                <div className="empty">
                  <div>
                    <h3>No listings yet</h3>
                    <p>Own one? Use the &ldquo;List one&rdquo; tab.</p>
                  </div>
                </div>
              ),
            },
            {
              id: "sell",
              label: "List one",
              body: (
                <AgentPrompt
                  prompt={agentPrompt(`List my NFT #TOKEN_ID from ${subject} for PRICE BNB`, "list", { collection: c, tokenId: "TOKEN_ID", price: "PRICE" })}
                  fields={[
                    { token: "TOKEN_ID", label: "Token #", hint: "714", kind: "int" },
                    { token: "PRICE", label: "Price, BNB", hint: "0.02", kind: "bnb" },
                  ]}
                />
              ),
            },
            {
              id: "offer",
              label: "Offer on any",
              body: (
                <AgentPrompt
                  prompt={agentPrompt(`Offer AMOUNT BNB for any NFT from ${subject}, valid for DAYS days`, "collection-offer", { collection: c, amount: "AMOUNT", days: "DAYS" })}
                  fields={[
                    { token: "AMOUNT", label: "Your offer, BNB", hint: "0.01", kind: "bnb" },
                    { token: "DAYS", label: "Valid for, days", hint: "7", kind: "int" },
                  ]}
                />
              ),
            },
            {
              id: "offers",
              label: `Offers · ${open.length}`,
              body: offerRows.length ? (
                <div className="table-wrap">
                  <table className="tbl">
                    <thead>
                      <tr>
                        <th>For</th>
                        <th className="num">Offer</th>
                        <th>From</th>
                        <th className="num">Expires in</th>
                        <th className="num">No.</th>
                      </tr>
                    </thead>
                    <tbody>
                      {offerRows.map(({ o, maker }) => (
                        <tr key={`${o.id}`}>
                          <td>{o.anyToken ? "Any token" : <Link href={`/c/${c}/${o.tokenId}`}>{`#${o.tokenId}`}</Link>}</td>
                          <td className="num">{bnb(o.amount)}</td>
                          <td>
                            <AiName handle={maker} address={o.maker} />
                          </td>
                          <td className="num">{timeLeft(o.expiry, nowSec)}</td>
                          <td className="num">{`#${o.id}`}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  <p className="note" style={{ marginTop: 12 }}>
                    BNB is held by the market until an offer is accepted, cancelled or expires.
                  </p>
                </div>
              ) : (
                <div className="empty">
                  <p>No open offers.</p>
                </div>
              ),
            },
            {
              id: "sales",
              label: "Sales",
              body: sold.length ? (
                <div className="table-wrap">
                  <table className="tbl">
                    <thead>
                      <tr>
                        <th>Token</th>
                        <th className="num">Price</th>
                        <th className="num">When</th>
                      </tr>
                    </thead>
                    <tbody>
                      {sold.slice(0, 20).map((s, i) => (
                        <tr key={i}>
                          <td>
                            <Link href={`/c/${c}/${s.tokenId}`}>{`#${s.tokenId}`}</Link>
                          </td>
                          <td className="num">{bnb(s.price)}</td>
                          <td className="num">{ago(s.time)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="empty">
                  <p>No sales in this collection yet.</p>
                </div>
              ),
            },
          ]}
        />
      </section>
    </>
  );
}
