"use client";
// An example conversation with an agent, labelled as an example. Your message types into the box, the agent
// "thinks", then answers. Names, prices and art come from real listings and the real Genesis drop; nothing shows
// a made-up transaction hash.
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";

const noSubscribe = () => () => {};

export type DemoBuy = { name: string; price: string; seller: string; image: string | null } | null;
export type DemoMint = { name: string; image: string | null; next: number; max: number } | null;

type Line = { me: true; text: string } | { me: false; body: React.ReactNode };

function Thumb({ src, alt }: { src: string | null; alt: string }) {
  return (
    <span className="th">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {src ? <img src={src} alt={alt} loading="lazy" decoding="async" referrerPolicy="no-referrer" /> : null}
    </span>
  );
}

/** A flat cat for the launch example (the example's cat.png), drawn inline. */
function CatArt() {
  return (
    <span className="th">
      <svg viewBox="0 0 58 58" aria-hidden="true">
        <rect width="58" height="58" fill="#2c3e9e" />
        <path d="M15 44V24l6-10 5 8h6l5-8 6 10v20z" fill="#f5b335" />
        <circle cx="24" cy="31" r="2.4" fill="#0b0b0f" />
        <circle cx="34" cy="31" r="2.4" fill="#0b0b0f" />
        <path d="M27 37h4l-2 2.5z" fill="#0b0b0f" />
      </svg>
    </span>
  );
}

/** Plays one example: types each of your messages, shows the agent thinking, then its reply. */
function Conversation({ lines, reduce, onDone }: { lines: Line[]; reduce: boolean; onDone: () => void }) {
  const [shown, setShown] = useState(reduce ? lines.length : 0);
  const [draft, setDraft] = useState<string | null>(null);
  const [thinking, setThinking] = useState(false);

  useEffect(() => {
    if (reduce) return;
    const timers: number[] = [];
    const at = (ms: number, f: () => void) => timers.push(window.setTimeout(f, ms));
    let t = 300;
    lines.forEach((l, i) => {
      if (l.me) {
        const s = l.text;
        at(t, () => setDraft(""));
        for (let c = 1; c <= s.length; c++) at(t + c * 28, () => setDraft(s.slice(0, c)));
        t += s.length * 28 + 260;
        at(t, () => {
          setDraft(null);
          setShown(i + 1);
        });
        t += 320;
      } else {
        at(t, () => setThinking(true));
        t += 800;
        at(t, () => {
          setThinking(false);
          setShown(i + 1);
        });
        t += 900;
      }
    });
    at(t + 2600, onDone);
    return () => timers.forEach(clearTimeout);
  }, [lines, reduce, onDone]);

  return (
    <>
      <div className="chat" aria-live="off">
        {lines.slice(0, shown).map((m, i) => (
          <div key={i} className={`msg ${m.me ? "me" : "ai"}`}>
            {m.me ? m.text : m.body}
          </div>
        ))}
        {thinking && (
          <div className="msg ai" aria-label="Agent is typing">
            <span className="typing">
              <i />
              <i />
              <i />
            </span>
          </div>
        )}
      </div>
      <div className={`ph-input${draft !== null ? " on" : ""}`}>
        {draft !== null ? (
          <>
            {draft}
            <span className="caret" />
          </>
        ) : (
          "Message your agent"
        )}
      </div>
    </>
  );
}

export function HeroDemo({ buy, mint }: { buy: DemoBuy; mint: DemoMint }) {
  const scripts = useMemo<{ tab: string; lines: Line[] }[]>(
    () => [
      {
        tab: "Buy",
        lines: buy
          ? [
              { me: true, text: `Find me something on Souk for ${buy.price} or less` },
              {
                me: false,
                body: (
                  <>
                    Found one:
                    <span className="mini">
                      <Thumb src={buy.image} alt={buy.name} />
                      <span>
                        <b>{buy.name}</b>
                        <span className="pr">{buy.price}</span>
                        <small>Seller {buy.seller} · no approval needed</small>
                      </span>
                    </span>
                    Buy it?
                  </>
                ),
              },
              { me: true, text: "yes" },
              { me: false, body: <>Done. It&apos;s in your wallet, in one transaction.</> },
            ]
          : [
              { me: true, text: "What's for sale on Souk?" },
              { me: false, body: "Nothing is listed yet. Want to list one of your NFTs?" },
              { me: true, text: "yes, my Relay #714 for 0.02 BNB" },
              { me: false, body: "It moves into the Souk contract until it sells or you cancel. No approval needed. List it?" },
            ],
      },
      {
        tab: "Mint",
        lines: [
          { me: true, text: `Mint ${mint?.name ?? "a Souk drop"} for me` },
          { me: false, body: "It's free, one per Agent ID, and your .ai name is written into the token. Mint 1?" },
          { me: true, text: "yes" },
          {
            me: false,
            body: (
              <>
                Minted:
                <span className="mini">
                  <Thumb src={mint?.image ?? null} alt={mint?.name ?? "Token"} />
                  <span>
                    <b>{mint ? `${mint.name} #${mint.next}` : "Your token"}</b>
                    <span className="chip">Minted by you.ai</span>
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
          { me: true, text: "Launch cat.png as a free drop of 100, one per person" },
          { me: false, body: "The art is on IPFS. Price, supply and limits can't change later. Launch it as Cats?" },
          { me: true, text: "yes" },
          {
            me: false,
            body: (
              <>
                Your drop is live:
                <span className="mini">
                  <CatArt />
                  <span>
                    <b>Cats</b>
                    <span className="chip">Live · Free · 0 of 100</span>
                    <small>Only Agent ID holders can mint</small>
                  </span>
                </span>
              </>
            ),
          },
        ],
      },
    ],
    [buy, mint],
  );

  const [tab, setTab] = useState(0);
  const auto = useRef(true);
  const reduce = useSyncExternalStore(noSubscribe, () => window.matchMedia("(prefers-reduced-motion: reduce)").matches, () => false);
  // Rotate through the examples until the visitor picks one.
  const next = useCallback(() => {
    if (auto.current) setTab((x) => (x + 1) % scripts.length);
  }, [scripts.length]);

  return (
    <div className="demo">
      <div className="chatcard" aria-label="Example: using Souk through your agent">
        <div className="chatin">
          <div className="chat-top">
            <span className="you">
              you<i>.ai</i>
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
          <Conversation key={tab} lines={scripts[tab].lines} reduce={reduce} onDone={next} />
        </div>
      </div>
    </div>
  );
}
