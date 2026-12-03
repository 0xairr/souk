import Link from "next/link";
import { notFound } from "next/navigation";
import { StarMark } from "@/components/Icons";
import { ListingCard } from "@/components/ListingCard";
import { EscrowNote } from "@/components/RiskNote";
import { dropMinters, drops, ownerOfHandle, shopListings, tradesOf } from "@/lib/data";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ handle: string }> }) {
  return { title: `${(await params).handle.toLowerCase().replace(/\.ai$/, "")}.ai on Souk` };
}

/** A .ai shop: what that person chose to list and their activity on Souk. It never shows what they hold. */
export default async function ShopPage({ params }: { params: Promise<{ handle: string }> }) {
  const handle = (await params).handle.toLowerCase().replace(/\.ai$/, "");
  if (!/^[a-z0-9]{1,64}$/.test(handle)) notFound();
  const owner = await ownerOfHandle(handle);
  if (!owner) notFound();
  const [ls, trades, allDrops] = await Promise.all([shopListings(handle), tradesOf(owner), drops()]);
  const created = allDrops.filter((d) => d.creatorHandle === handle);
  const minted = (await Promise.all(allDrops.map((d) => dropMinters(d.address)))).flat().filter((h) => h === handle).length;

  return (
    <div className="wrap pg">
      <Link className="back" href="/agents">
        All shops
      </Link>
      <div className="shead">
        <span className="avatar">{handle[0]}</span>
        <div className="stack" style={{ gap: 8, minWidth: 0 }}>
          <span className="badge">
            <StarMark /> Agent ID holder, one person
          </span>
          <h1>{`${handle}.ai`}</h1>
        </div>
      </div>
      <dl className="stats stats--4">
        <div className="stat">
          <dt>{ls.length}</dt>
          <dd>Listed now</dd>
        </div>
        <div className="stat">
          <dt>{trades.toString()}</dt>
          <dd>
            Completed trades on Souk<small>Every sale counts, whatever its price.</small>
          </dd>
        </div>
        <div className="stat">
          <dt>{minted}</dt>
          <dd>Tokens minted on Souk</dd>
        </div>
        <div className="stat">
          <dt>{created.length}</dt>
          <dd>Drops created</dd>
        </div>
      </dl>
      {created.length > 0 && (
        <ul className="chips" style={{ marginTop: 18 }}>
          {created.map((d) => (
            <li key={d.address}>
              <Link href={`/drops/${d.address}`}>{d.name}</Link>
            </li>
          ))}
        </ul>
      )}
      <section className="sec" style={{ marginTop: 40 }} aria-labelledby="listed">
        <div className="sec-head">
          <h2 id="listed">Listed</h2>
          <p>What {handle}.ai chose to list. Souk never shows what anyone holds.</p>
        </div>
        {ls.length ? (
          <div className="grid">
            {ls.map((l) => (
              <ListingCard key={`${l.collection}-${l.tokenId}`} listing={l} />
            ))}
          </div>
        ) : (
          <p className="empty">Nothing listed right now.</p>
        )}
        <div style={{ marginTop: 14 }}>
          <EscrowNote />
        </div>
      </section>
    </div>
  );
}
