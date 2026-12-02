"use client";

// Shown when a page can't be built, almost always because BNB Chain (our RPC) couldn't be read.
export default function PageError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <section className="panel stack" style={{ marginTop: 24 }}>
      <h2>We couldn&apos;t read BNB Chain just now</h2>
      <p className="lede">
        Every figure on Souk comes straight from the chain, so this page has nothing to show until the chain answers.
        Your NFTs and BNB are unaffected. Try again in a minute.
      </p>
      <p>
        <button type="button" className="btn btn--acc" onClick={() => reset()}>
          Try again
        </button>
      </p>
    </section>
  );
}
