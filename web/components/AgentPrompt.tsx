"use client";
import { useState, useSyncExternalStore } from "react";
import { FALLBACK_SITE } from "@/lib/siteUrl";

export type PromptField = { token: string; label: string; hint?: string; kind: "bnb" | "int" | "address" | "name" };

const VALID: Record<PromptField["kind"], RegExp> = {
  bnb: /^\d{1,12}(\.\d{1,18})?$/,
  int: /^\d{1,78}$/,
  address: /^0x[0-9a-fA-F]{40}$/,
  name: /^[a-z0-9]{1,64}$/,
};

/**
 * The sentence to give your agent, with a copy button. Placeholders (PRICE, AMOUNT, TOKEN_ID, …) get small inputs;
 * Copy unlocks once they are filled. The agent fills in your wallet address itself (`baw wallet address`).
 */
export function AgentPrompt({ title, prompt, fields = [] }: { title: string; prompt: string; fields?: PromptField[] }) {
  const [copied, setCopied] = useState(false);
  const [values, setValues] = useState<Record<string, string>>({});
  const ready = fields.every((f) => VALID[f.kind].test(values[f.token] ?? ""));
  // Without a configured site URL the server writes a stand-in; the browser knows the real origin.
  const origin = useSyncExternalStore(noSubscribe, () => window.location.origin, () => null);
  const base = origin ? prompt.split(FALLBACK_SITE).join(origin) : prompt;
  const filled = fillPrompt(base, fields, values);
  const [sentence, url] = splitUrl(filled);

  return (
    <figure className="prompt">
      <figcaption>{title}</figcaption>
      {fields.length > 0 && (
        <div className="prompt-fields">
          {fields.map((f) => (
            <label key={f.token}>
              {f.label}
              <input
                value={values[f.token] ?? ""}
                onChange={(e) => setValues({ ...values, [f.token]: f.kind === "name" ? e.target.value.trim().toLowerCase().replace(/\.ai$/, "") : e.target.value.trim() })}
                inputMode={f.kind === "address" || f.kind === "name" ? "text" : "decimal"}
                placeholder={f.hint}
              />
            </label>
          ))}
        </div>
      )}
      <p className="prompt-text">{sentence}</p>
      {url && <p className="prompt-url">{url}</p>}
      <p className="note">Your agent puts in your wallet address itself.</p>
      <button
        type="button"
        className="btn btn--acc"
        disabled={!ready}
        onClick={async () => {
          await navigator.clipboard.writeText(filled);
          setCopied(true);
          setTimeout(() => setCopied(false), 2000);
        }}
      >
        {!ready ? "Fill in the fields to copy" : copied ? "Copied" : "Copy for your agent"}
      </button>
    </figure>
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
