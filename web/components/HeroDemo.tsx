"use client";
// An example chat in a phone: what using Souk through an agent looks like. It is labelled as an example and shows
// no made-up transaction hashes; names and prices come from real listings when there are any.
import { useEffect, useRef, useState, useSyncExternalStore } from "react";

const noSubscribe = () => () => {};

type Msg = { me: boolean; text: string; note?: string };
type Script = { tab: string; lines: Msg[] };

export function HeroDemo({ buy, mint }: { buy: { name: string; price: string } | null; mint: string | null }) {
  const scripts: Script[] = [
    {
      tab: "Buy",
      lines: buy
        ? [
            { me: true, text: `Find me something on Souk for ${buy.price} or less` },
            { me: false, text: `${buy.name} is listed for ${buy.price}. The seller holds an Agent ID and no approval is needed. Buy it?` },
            { me: true, text: "yes" },
            { me: false, text: "Sent from your Agentic Wallet.", note: "One transaction. The NFT comes straight to you." },
          ]
        : [
            { me: true, text: "What's for sale on Souk?" },
            { me: false, text: "Nothing is listed yet. Want to list one of your NFTs?" },
          ],
    },
    {
      tab: "Mint",
      lines: [
        { me: true, text: `Mint ${mint ?? "a Souk drop"} for me` },
        { me: false, text: "It's open, free, one per Agent ID. Your .ai name gets recorded on the token. Mint 1?" },
        { me: true, text: "yes" },
        { me: false, text: "Minted.", note: "The token says: Minted by you.ai" },
      ],
    },
    {
      tab: "Launch",
      lines: [
        { me: true, text: "Launch cat.png as a free drop of 100, one per person" },
        { me: false, text: "Uploading the art to IPFS. Name it Cats? Price, supply and limits can't change later." },
        { me: true, text: "yes, Cats" },
        { me: false, text: "Your drop is live.", note: "Only Agent ID holders can mint it." },
      ],
    },
  ];

  const [tab, setTab] = useState(0);
  const [shown, setShown] = useState(0);
  const [typing, setTyping] = useState(false);
  const auto = useRef(true);
  const reduce = useSyncExternalStore(noSubscribe, () => window.matchMedia("(prefers-reduced-motion: reduce)").matches, () => false);
  const go = (i: number) => {
    setShown(0);
    setTab(i);
  };

  useEffect(() => {
    if (reduce) return;
    const lines = scripts[tab].lines;
    const timers: number[] = [];
    let t = 400;
    lines.forEach((l, i) => {
      if (!l.me) {
        timers.push(window.setTimeout(() => setTyping(true), t));
        t += 900;
      }
      timers.push(
        window.setTimeout(() => {
          setTyping(false);
          setShown(i + 1);
        }, t),
      );
      t += l.me ? 700 : 500;
    });
    if (auto.current) timers.push(window.setTimeout(() => go((tab + 1) % scripts.length), t + 2600));
    return () => timers.forEach(clearTimeout);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, reduce]);

  const visible = reduce ? scripts[tab].lines.length : shown;

  return (
    <div className="demo">
      <div className="phone" aria-label="Example chat with an agent">
        <div className="ph-head">
          <b>Your agent</b>
          <small>Example</small>
        </div>
        <div className="chat" aria-live="polite">
          {scripts[tab].lines.slice(0, visible).map((m, i) => (
            <div key={`${tab}-${i}`} className={`msg ${m.me ? "me" : "ai"}`}>
              {m.text}
              {m.note && <small>{m.note}</small>}
            </div>
          ))}
          {typing && (
            <div className="msg ai" aria-label="typing">
              <span className="typing">
                <i />
                <i />
                <i />
              </span>
            </div>
          )}
        </div>
        <div className="ph-input">Message your agent</div>
      </div>
      <div className="demo-sw" role="group" aria-label="Example">
        {scripts.map((s, i) => (
          <button
            key={s.tab}
            type="button"
            aria-pressed={tab === i}
            onClick={() => {
              auto.current = false;
              go(i);
            }}
          >
            {s.tab}
          </button>
        ))}
      </div>
    </div>
  );
}
