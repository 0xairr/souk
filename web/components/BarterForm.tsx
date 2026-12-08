"use client";
import { useMemo, useState } from "react";
import { barterPrompt } from "@/lib/barter/docs";
import { AgentPrompt } from "./AgentPrompt";

type Row = { collection: string; tokenId: string; any: boolean };
const ADDR = /^0x[0-9a-fA-F]{40}$/;
const INT = /^\d{1,78}$/;
const BNB = /^\d{1,12}(\.\d{1,18})?$/;
const empty = (): Row => ({ collection: "", tokenId: "", any: false });

function Rows({ rows, setRows, allowAny, side }: { rows: Row[]; setRows: (r: Row[]) => void; allowAny: boolean; side: string }) {
  const set = (i: number, p: Partial<Row>) => setRows(rows.map((x, k) => (k === i ? { ...x, ...p } : x)));
  return (
    <ul className="dd-rows">
      {rows.map((r, i) => (
        <li key={i} className="dd-row">
          <input className="inp" aria-label={`${side}: collection address ${i + 1}`} placeholder="Collection 0x…" value={r.collection} spellCheck={false} onChange={(e) => set(i, { collection: e.target.value.trim() })} />
          <div className="dd-row-b">
            <input className="inp" aria-label={`${side}: token number ${i + 1}`} placeholder={r.any ? "any token" : "Token #"} disabled={r.any} value={r.any ? "" : r.tokenId} inputMode="numeric" onChange={(e) => set(i, { tokenId: e.target.value.trim() })} />
            {allowAny && (
              <label className="dd-check">
                <input type="checkbox" checked={r.any} onChange={(e) => set(i, { any: e.target.checked })} /> any token
              </label>
            )}
            {rows.length > 1 && (
              <button type="button" className="dd-x" onClick={() => setRows(rows.filter((_, k) => k !== i))}>
                Remove
              </button>
            )}
          </div>
        </li>
      ))}
      {rows.length < 8 && (
        <li>
          <button type="button" className="dd-add" onClick={() => setRows([...rows, empty()])}>
            + another NFT
          </button>
        </li>
      )}
    </ul>
  );
}

/** A blank deed to fill in. It writes the offer-swap sentence for your agent; nothing here talks to a wallet. */
export function BarterForm({ initialTaker, initialWant }: { initialTaker?: string; initialWant?: { collection: string; tokenId: string } }) {
  const [give, setGive] = useState<Row[]>([empty()]);
  const [want, setWant] = useState<Row[]>([initialWant ? { ...initialWant, any: false } : empty()]);
  const [taker, setTaker] = useState(initialTaker ?? "");
  const [days, setDays] = useState("7");
  const [giveBnb, setGiveBnb] = useState("");
  const [wantBnb, setWantBnb] = useState("");

  const problems = useMemo(() => {
    const p: string[] = [];
    const ok = (r: Row, any: boolean) => ADDR.test(r.collection) && (any ? true : INT.test(r.tokenId));
    if (!give.every((r) => ok(r, false))) p.push("Each NFT you give needs a collection address and a token number.");
    if (!want.every((r) => ok(r, r.any))) p.push("Each NFT you want needs a collection address and a token number, or \"any token\".");
    if (taker && !ADDR.test(taker)) p.push("The taker must be a wallet address (0x…), or left empty for anyone.");
    if (!/^\d{1,2}$/.test(days) || Number(days) < 1 || Number(days) > 90) p.push("Days must be 1 to 90.");
    if (giveBnb && !BNB.test(giveBnb)) p.push("WBNB you add must be an amount like 0.05.");
    if (wantBnb && !BNB.test(wantBnb)) p.push("WBNB you ask for must be an amount like 0.05.");
    return p;
  }, [give, want, taker, days, giveBnb, wantBnb]);
  const ready = problems.length === 0;
  const touched = [...give, ...want].some((r) => r.collection || r.tokenId) || !!(giveBnb || wantBnb);

  const sentence = barterPrompt("Make this swap offer", "offer-swap", {
    give: give.map((r) => `${r.collection.toLowerCase()}:${r.tokenId}`).join(","),
    want: want.map((r) => `${r.collection.toLowerCase()}:${r.any ? "*" : r.tokenId}`).join(","),
    taker: taker.toLowerCase(),
    days,
    giveWbnb: giveBnb,
    wantWbnb: wantBnb,
  });

  return (
    <form className="dd-form" onSubmit={(e) => e.preventDefault()}>
      <div className="dd dd--form">
        <div className="dd-sheet">
          <div className="dd-half dd-l">
            <h2 className="dd-no">You give</h2>
            <p className="dd-hint">NFTs in your wallet. They stay there until someone takes the swap.</p>
            <Rows rows={give} setRows={setGive} allowAny={false} side="You give" />
            <label className="field dd-plus">
              <span>Plus WBNB from you</span>
              <input className="inp" value={giveBnb} onChange={(e) => setGiveBnb(e.target.value.trim())} placeholder="optional, e.g. 0.05" inputMode="decimal" />
            </label>
          </div>
          <div className="dd-half dd-r">
            <h2 className="dd-no">You want</h2>
            <p className="dd-hint">Exact tokens, or tick &quot;any token&quot; to take any one of a collection.</p>
            <Rows rows={want} setRows={setWant} allowAny side="You want" />
            <label className="field dd-plus">
              <span>Plus WBNB to you</span>
              <input className="inp" value={wantBnb} onChange={(e) => setWantBnb(e.target.value.trim())} placeholder="optional, e.g. 0.05" inputMode="decimal" />
            </label>
          </div>
          <span key={ready ? "r" : "d"} className={`dd-stamp ${ready ? "is-open" : "is-draft"}`}>
            {ready ? "Ready" : "Draft"}
          </span>
        </div>
      </div>

      <div className="dd-foot">
        <label className="field">
          <span>Only this wallet may take it</span>
          <input className="inp" value={taker} onChange={(e) => setTaker(e.target.value.trim())} placeholder="optional: 0x…, or empty for any Agent ID holder" spellCheck={false} />
        </label>
        <label className="field">
          <span>Days open</span>
          <input className="inp" value={days} onChange={(e) => setDays(e.target.value.trim())} inputMode="numeric" />
        </label>
      </div>

      {ready ? (
        <AgentPrompt title="Sign it through your agent" prompt={sentence} />
      ) : (
        <ul className={`dd-problems${touched ? "" : " is-quiet"}`}>
          {touched ? problems.map((p) => <li key={p}>{p}</li>) : <li>Fill in both halves and your agent&apos;s sentence appears here.</li>}
        </ul>
      )}
    </form>
  );
}
