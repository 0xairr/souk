import { notFound } from "next/navigation";
import { ListingCard } from "@/components/ListingCard";
import { EscrowNote } from "@/components/RiskNote";
import Link from "next/link";
import { dropMinters, drops, ownerOfHandle, shopListings, tradesOf } from "@/lib/data";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ handle: string }> }) {
  return { title: `${(await params).handle.toLowerCase().replace(/\.ai$/, "")}.ai on Souk` };
}

/** A .ai stall: what that person chose to list and their activity on Souk. It never shows what they hold. */
export default async function ShopPage({ params }: { params: Promise<{ handle: string }> }) {
  const handle = (await params).handle.toLowerCase().replace(/\.ai$/, "");
  if (!/^[a-z0-9]{1,64}$/.test(handle)) notFound();
  const owner = await ownerOfHandle(handle);
  if (!owner) notFound();
  const [ls, trades, allDrops] = await Promise.all([shopListings(handle), tradesOf(owner), drops()]);
  const created = allDrops.filter((d) => d.creatorHandle === handle);
  const minted = (await Promise.all(allDrops.map((d) => dropMinters(d.address)))).flat().filter((h) => h === handle).length;
  const title = `${handle}.ai's stall`;

  return (
    <section className="section">
      <div className="page-head">
        <h1>{title}</h1>
        <p className="lede">
          {handle}.ai on Souk: what they chose to list, and what they have done here. Read from the chain; one Agent ID
          is one person.
        </p>
        <dl className="facts">
          <dt>Completed trades on Souk</dt>
          <dd>{trades.toString()}</dd>
          <dt>Tokens minted on Souk</dt>
          <dd>{minted}</dd>
          <dt>Drops created</dt>
          <dd>
            {created.length
              ? created.map((d, i) => (
                  <span key={d.address}>
                    {i ? ", " : ""}
                    <Link href={`/drops/${d.address}`}>{d.name}</Link>
                  </span>
                ))
              : "None"}
          </dd>
        </dl>
      </div>
      {ls.length ? (
        <div className="stalls">
          {ls.map((l) => (
            <ListingCard key={`${l.collection}-${l.tokenId}`} listing={l} />
          ))}
        </div>
      ) : (
        <p className="empty">Nothing listed right now.</p>
      )}
      <div style={{ marginTop: "1.25rem" }}>
        <EscrowNote />
      </div>
    </section>
  );
}
