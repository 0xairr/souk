import Link from "next/link";
import { NftImage } from "@/components/NftImage";
import { bnb, drops } from "@/lib/data";
import { displayUri } from "@/lib/media";

export const dynamic = "force-dynamic";

export const metadata = { title: "Souk drops" };

export default async function DropsPage() {
  const all = (await drops()).slice().reverse(); // newest first
  return (
    <section className="section">
      <div className="page-head">
        <h1>Drops</h1>
        <p className="lede">
          NFT collections launched on Souk. Only Agent ID holders can mint, so one per person means one per person, and
          every token records the .ai name that minted it.
        </p>
        <p>
          <Link href="/create">Create a drop</Link>
        </p>
      </div>
      {all.length ? (
        <div className="stalls">
          {all.map((d) => (
            <Link key={d.address} className="stall" href={`/drops/${d.address}`}>
              <NftImage src={displayUri(d.perTokenImage ? `${d.image}1${d.imageExt}` : d.image)} alt={d.name} />
              <div className="sign">
                <span className="sign-name">{d.name}</span>
                <span className="sign-price">{d.price === 0n ? "Free" : bnb(d.price)}</span>
                <span className="sign-seller">by {d.creatorHandle}.ai</span>
                <span className="sign-reserved">{`${d.totalMinted} of ${d.maxSupply} minted`}</span>
              </div>
            </Link>
          ))}
        </div>
      ) : (
        <p className="empty">
          No drops yet. <Link href="/create">Create the first one</Link>.
        </p>
      )}
    </section>
  );
}
