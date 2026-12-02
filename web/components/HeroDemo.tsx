"use client";
// An example conversation with an agent, labelled as an example. Every message is laid out from the start and
// revealed in turn, so the card never sits empty or jumps in size. Names, prices and art come from real listings
// and the real Genesis drop; nothing shows a made-up transaction hash.
import { useEffect, useRef, useState, useSyncExternalStore } from "react";

const noSubscribe = () => () => {};

export type DemoBuy = { name: string; price: string; seller: string; image: string | null } | null;
export type DemoMint = { name: string; image: string | null; next: number; max: number } | null;

type Line = { me: boolean; body: React.ReactNode };

function Thumb({ src, alt }: { src: string | null; alt: string }) {
  return (
    <span className="dthumb">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {src ? <img src={src} alt={alt} loading="lazy" decoding="async" referrerPolicy="no-referrer" /> : null}
    </span>
  );
}

/** A flat cat for the launch example (the example's cat.png), drawn inline. */
function CatArt() {
  return (
    <span className="dthumb">
      <svg viewBox="0 0 58 58" aria-hidden="true">
        <rect width="58" height="58" fill="#2c3e9e" />
        <path d="M15 44V24l6-10 5 8h6l5-8 6 10v20z" fill="#ffb23f" />
        <circle cx="24" cy="31" r="2.4" fill="#0b0b0f" />
        <circle cx="34" cy="31" r="2.4" fill="#0b0b0f" />
        <path d="M27 37h4l-2 2.5z" fill="#0b0b0f" />
      </svg>
    </span>
  );
}

export function HeroDemo({ buy, mint }: { buy: DemoBuy; mint: DemoMint }) {
  const scripts: { tab: string; lines: Line[] }[] = [
    {
      tab: "Buy",
      lines: buy
        ? [
            { me: true, body: `Find me something on Souk for ${buy.price} or less` },
            {
              me: false,
              body: (
                <>
                  Found one:
                  <span className="dcard-mini">
                    <Thumb src={buy.image} alt={buy.name} />
                    <span>
                      <b>{buy.name}</b>
                      <span className="dprice">{buy.price}</span>
                      <small>Seller {buy.seller} · no approval needed</small>
                    </span>
                  </span>
                  Buy it?
                </>
              ),
            },
            { me: true, body: "yes" },
            { me: false, body: <>Done. It&apos;s in your wallet, in one transaction.</> },
          ]
        : [
            { me: true, body: "What's for sale on Souk?" },
            { me: false, body: "Nothing is listed yet. Want to list one of your NFTs?" },
          ],
    },
    {
      tab: "Mint",
      lines: [
        { me: true, body: `Mint ${mint?.name ?? "a Souk drop"} for me` },
        { me: false, body: "It's free, one per Agent ID, and your .ai name is written into the token. Mint 1?" },
        { me: true, body: "yes" },
        {
          me: false,
          body: (
            <>
              Minted:
              <span className="dcard-mini">
                <Thumb src={mint?.image ?? null} alt={mint?.name ?? "Token"} />
                <span>
                  <b>{mint ? `${mint.name} #${mint.next}` : "Your token"}</b>
                  <span className="dchip">Minted by you.ai</span>
                </span>
              </span>
            </>
          ),
        },
      ],
    },
    {
      tab: "Launch",
      lines: [
        { me: true, body: "Launch cat.png as a free drop of 100, one per person" },
        { me: false, body: "The art is on IPFS. Price, supply and limits can't change later. Launch it as Cats?" },
        { me: true, body: "yes" },
        {
          me: false,
          body: (
            <>
              Your drop is live:
              <span className="dcard-mini">
                <CatArt />
                <span>
                  <b>Cats</b>
                  <span className="dchip">Live · Free · 0 of 100</span>
                  <small>Only Agent ID holders can mint</small>
                </span>
              </span>
            </>
          ),
        },
      ],
    },
  ];

  const [tab, setTab] = useState(0);
  const auto = useRef(true);
  const reduce = useSyncExternalStore(noSubscribe, () => window.matchMedia("(prefers-reduced-motion: reduce)").matches, () => false);

  // Rotate through the examples until the visitor picks one. Each example appears in full within half a second.
  useEffect(() => {
    if (reduce || !auto.current) return;
    const t = window.setTimeout(() => setTab((x) => (x + 1) % scripts.length), 6500);
    return () => clearTimeout(t);
  }, [tab, reduce, scripts.length]);

  const lines = scripts[tab].lines;

  return (
    <div className="demo">
      <div className="chatcard" aria-label="Example: using Souk through your agent">
        <div className="chat-top">
          <span className="chat-who">
            <span className="avatar">A</span>
            <b>Your agent</b>
            <small>Example</small>
          </span>
          <div className="demo-sw" role="group" aria-label="Show an example">
            {scripts.map((s, i) => (
              <button
                key={s.tab}
                type="button"
                aria-pressed={tab === i}
                onClick={() => {
                  auto.current = false;
                  setTab(i);
                }}
              >
                {s.tab}
              </button>
            ))}
          </div>
        </div>
        <div className="chat" key={tab}>
          {lines.map((m, i) => (
            <div key={i} className={`msg ${m.me ? "me" : "ai"}`} style={{ "--i": i } as React.CSSProperties}>
              {m.body}
            </div>
          ))}
        </div>
        <div className="ph-input">Message your agent</div>
      </div>
    </div>
  );
}
