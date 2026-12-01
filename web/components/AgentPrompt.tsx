"use client";
import { useState } from "react";

/** The exact sentence to give your agent, with a copy button. Nothing on Souk's site ever signs or connects a wallet. */
export function AgentPrompt({ title, prompt }: { title: string; prompt: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <figure className="prompt">
      <figcaption>{title}</figcaption>
      <p className="prompt-text">{prompt}</p>
      <button
        type="button"
        className="button"
        onClick={async () => {
          await navigator.clipboard.writeText(prompt);
          setCopied(true);
          setTimeout(() => setCopied(false), 2000);
        }}
      >
        {copied ? "Copied" : "Copy for your agent"}
      </button>
    </figure>
  );
}
