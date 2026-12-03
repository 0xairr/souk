"use client";
import { useState, useSyncExternalStore } from "react";
import { FALLBACK_SITE } from "@/lib/siteUrl";

export type PromptField = {
  token: string;
  label: string;
  hint?: string;
  kind: "bnb" | "int" | "address" | "name";
  /** a dropdown instead of a text box; picking "other" shows a text box */
  options?: [value: string, label: string][];
};

const VALID: Record<PromptField["kind"], RegExp> = {
  bnb: /^\d{1,12}(\.\d{1,18})?$/,
  int: /^\d{1,78}$/,
  address: /^0x[0-9a-fA-F]{40}$/,
  name: /^[a-z0-9]{1,64}$/,
};
const OTHER = "other";

/**
 * Ask your agent: a few fields and one copy button. The full instruction (sentence plus the plan link) is one
 * click away under "What your agent gets", so nothing is hidden. The agent fills in the wallet address itself.
 */
export function AgentPrompt({ title, prompt, fields = [], button = "Copy for your agent" }: { title?: React.ReactNode; prompt: string; fields?: PromptField[]; button?: string }) {
  const [copied, setCopied] = useState(false);
  const [values, setValues] = useState<Record<string, string>>({});
  const [picked, setPicked] = useState<Record<string, string>>({});
  const ready = fields.every((f) => VALID[f.kind].test(values[f.token] ?? ""));
  // Without a configured site URL the server writes a stand-in; the browser knows the real origin.
  const origin = useSyncExternalStore(noSubscribe, () => window.location.origin, () => null);
  const base = origin ? prompt.split(FALLBACK_SITE).join(origin) : prompt;
  const filled = fillPrompt(base, fields, values);
  const [sentence, url] = splitUrl(filled);
  const put = (f: PromptField, v: string) =>
    setValues((x) => ({ ...x, [f.token]: f.kind === "name" ? v.trim().toLowerCase().replace(/\.ai$/, "") : v.trim() }));

  return (
    <div className="ask">
      {title && <h3 className="ask-t">{title}</h3>}
      {fields.length > 0 && (
        <div className="ask-f" style={{ "--n": fields.length } as React.CSSProperties}>
          {fields.map((f) => (
            <div key={f.token} className="field">
              <label htmlFor={`f-${f.token}`}>
                <span>{f.label}</span>
              </label>
              {f.options ? (
                <>
                  <select
                    id={`f-${f.token}`}
                    className="inp"
                    value={picked[f.token] ?? ""}
                    onChange={(e) => {
                      const v = e.target.value;
                      setPicked((x) => ({ ...x, [f.token]: v }));
                      put(f, v === OTHER ? "" : v);
                    }}
                  >
                    <option value="">Choose</option>
                    {f.options.map(([v, l]) => (
                      <option key={v} value={v}>
                        {l}
                      </option>
                    ))}
                    <option value={OTHER}>Other contract…</option>
                  </select>
                  {picked[f.token] === OTHER && (
                    <input className="inp" style={{ marginTop: 8 }} aria-label={`${f.label}: contract address`} placeholder="0x…" onChange={(e) => put(f, e.target.value)} />
                  )}
                </>
              ) : (
                <input
                  id={`f-${f.token}`}
                  className="inp"
                  value={values[f.token] ?? ""}
                  onChange={(e) => put(f, e.target.value)}
                  inputMode={f.kind === "bnb" ? "decimal" : f.kind === "int" ? "numeric" : "text"}
                  placeholder={f.hint}
                  autoComplete="off"
                  spellCheck={false}
                />
              )}
            </div>
          ))}
        </div>
      )}
      <button
        type="button"
        className="btn btn-a full"
        disabled={!ready}
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(filled);
            setCopied(true);
            setTimeout(() => setCopied(false), 2000);
          } catch {}
        }}
      >
        {!ready ? "Fill in to copy" : copied ? "Copied. Paste it to your agent" : button}
      </button>
      <p className="note">NFT prices can go to zero. Souk promises no returns.</p>
      <details className="ask-see">
        <summary>What your agent gets</summary>
        <p className="prompt-text">{sentence}</p>
        {url && <p className="purl">{url}</p>}
        <p className="note">Your agent adds your wallet address, shows you the summary and warnings, and sends only after you say yes.</p>
      </details>
    </div>
  );
}

/** Put each field's value in place of its whole-word token (PRICE, never PRICES). Unfilled tokens stay. */
export function fillPrompt(prompt: string, fields: { token: string }[], values: Record<string, string>): string {
  return fields.reduce((t, f) => t.replace(new RegExp(String.raw`\b${f.token}\b`, "g"), values[f.token] || f.token), prompt);
}

const noSubscribe = () => () => {};

function splitUrl(text: string): [string, string | null] {
  const m = text.match(/https?:\/\/\S+/);
  if (!m) return [text, null];
  return [text.replace(m[0], "the link below").replace(/\s+/g, " "), m[0]];
}
