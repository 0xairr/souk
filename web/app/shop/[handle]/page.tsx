import { notFound } from "next/navigation";
import { ListingCard } from "@/components/ListingCard";
import { EscrowNote } from "@/components/RiskNote";
import { ownerOfHandle, shopListings, tradesOf } from "@/lib/data";

export const dynamic = "force-dynamic";

/** A .ai shop: only what that person chose to list. Souk never shows what someone holds or looks up wallets by name. */
export default async function ShopPage({ params }: { params: Promise<{ handle: string }> }) {
  const handle = decodeURIComponent((await params).handle).toLowerCase().replace(/\.ai$/, "");
  if (!/^[a-z0-9]{1,64}$/.test(handle)) notFound();
  const owner = await ownerOfHandle(handle);
  if (!owner) notFound();
  const [ls, trades] = await Promise.all([shopListings(handle), tradesOf(owner)]);
  const title = `${handle}.ai's stall`;

  return (
    <section className="section">
      <div className="page-head">
        <h1>{title}</h1>
        <p className="lede">
          Only what {handle}.ai has listed on Souk, in verified collections and Souk drops. Souk never shows what anyone
          holds.
        </p>
        <p>{trades === 0n ? "No completed trades on Souk yet." : `${trades} completed trade${trades === 1n ? "" : "s"} on Souk.`}</p>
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
