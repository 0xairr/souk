"use client";
import { useMemo, useState } from "react";
import { barterPrompt } from "@/lib/barter/docs";
import { AgentPrompt } from "./AgentPrompt";

type Row = { collection: string; tokenId: string; any: boolean };
const ADDR = /^0x[0-9a-fA-F]{40}$/;
const INT = /^\d{1,78}$/;
const BNB = /^\d{1,12}(\.\d{1,18})?$/;
const empty = (): Row => ({ collection: "", tokenId: "", any: false });

function Rows({ title, rows, setRows, allowAny }: { title: string; rows: Row[]; setRows: (r: Row[]) => void; allowAny: boolean }) {
  return (
    <fieldset className="bx-set">
      <legend>{title}</legend>
      {rows.map((r, i) => (
        <div key={i} className="bx-row">
          <input className="inp" aria-label="Collection address" placeholder="Collection 0x…" value={r.collection} onChange={(e) => setRows(rows.map((x, k) => (k === i ? { ...x, collection: e.target.value.trim() } : x)))} />
          <input className="inp" aria-label="Token number" placeholder={r.any ? "any" : "Token #"} disabled={r.any} value={r.any ? "" : r.tokenId} inputMode="numeric" onChange={(e) => setRows(rows.map((x, k) => (k === i ? { ...x, tokenId: e.target.value.trim() } : x)))} />
          {allowAny && (
            <label className="bx-any-pick">
              <input type="checkbox" checked={r.any} onChange={(e) => setRows(rows.map((x, k) => (k === i ? { ...x, any: e.target.checked } : x)))} /> any token
            </label>
          )}
          {rows.length > 1 && (
            <button type="button" className="btn btn-o sm" onClick={() => setRows(rows.filter((_, k) => k !== i))}>
              Remove
            </button>
          )}
        </div>
      ))}
      {rows.length < 8 && (
        <button type="button" className="btn btn-o sm" onClick={() => setRows([...rows, empty()])}>
          Add another NFT
        </button>
      )}
    </fieldset>
  );
}

/** Builds the offer-swap sentence for your agent. Nothing here talks to a wallet; the agent gets the plan from Souk. */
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

  const sentence = barterPrompt("Make this swap offer", "offer-swap", {
    give: give.map((r) => `${r.collection.toLowerCase()}:${r.tokenId}`).join(","),
    want: want.map((r) => `${r.collection.toLowerCase()}:${r.any ? "*" : r.tokenId}`).join(","),
    taker: taker.toLowerCase(),
    days,
    giveWbnb: giveBnb,
    wantWbnb: wantBnb,
  });

  return (
    <form className="stack" onSubmit={(e) => e.preventDefault()}>
      <Rows title="You give (NFTs in your wallet)" rows={give} setRows={setGive} allowAny={false} />
      <label className="field bx-field">
        <span>WBNB you add (optional; stays in your wallet, pulled only at the swap)</span>
        <input className="inp" value={giveBnb} onChange={(e) => setGiveBnb(e.target.value.trim())} placeholder="0" inputMode="decimal" />
      </label>
      <Rows title="You want" rows={want} setRows={setWant} allowAny />
      <label className="field bx-field">
        <span>WBNB you ask the other side to add (optional; paid to you at the swap)</span>
        <input className="inp" value={wantBnb} onChange={(e) => setWantBnb(e.target.value.trim())} placeholder="0" inputMode="decimal" />
      </label>
      <label className="field bx-field">
        <span>Only this wallet may accept (optional)</span>
        <input className="inp" value={taker} onChange={(e) => setTaker(e.target.value.trim())} placeholder="0x… or empty for any Agent ID holder" />
      </label>
      <label className="field bx-field">
        <span>Days the offer stays open (1 to 90)</span>
        <input className="inp" value={days} onChange={(e) => setDays(e.target.value.trim())} inputMode="numeric" />
      </label>
      {problems.length > 0 ? (
        <ul className="bx-problems">{problems.map((p) => <li key={p}>{p}</li>)}</ul>
      ) : (
        <AgentPrompt title="Give this to your agent" prompt={sentence} />
      )}
    </form>
  );
}
