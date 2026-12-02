import Link from "next/link";

export default function NotFound() {
  return (
    <section className="panel stack" style={{ marginTop: 24 }}>
      <h1>Not here</h1>
      <p className="lede">There&apos;s nothing at this address on Souk. It may be a hidden drop, a wrong link, or a name that isn&apos;t an Agent ID.</p>
      <div className="row">
        <Link className="btn btn--acc" href="/market">
          Go to the market
        </Link>
        <Link className="btn btn--out" href="/drops">
          See drops
        </Link>
      </div>
    </section>
  );
}
