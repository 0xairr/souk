"use client";
// The interactive bits of the page frame: nav highlighting, theme switch, mobile tabs and the "use with your
// agent" sheet. Everything else on Souk is rendered on the server.
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { FALLBACK_SITE } from "@/lib/siteUrl";
import { ClipIcon, CloseIcon, DropIcon, GridIcon, HomeIcon, PlusIcon, SunIcon } from "./Icons";

const NAV = [
  { href: "/market", label: "Market" },
  { href: "/drops", label: "Drops" },
  { href: "/agents", label: "Agents" },
  { href: "/judges", label: "Judges" },
];

function active(path: string, href: string) {
  if (href === "/") return path === "/";
  if (href === "/market") return path === "/market" || path.startsWith("/c/") || path === "/sell";
  if (href === "/drops") return path.startsWith("/drops") || path === "/create";
  if (href === "/agents") return path === "/agents" || path.startsWith("/shop/");
  return path.startsWith(href);
}

export function NavLinks() {
  const path = usePathname();
  return (
    <nav className="links" aria-label="Main">
      {NAV.map((n) => (
        <Link key={n.href} href={n.href} aria-current={active(path, n.href) ? "page" : undefined}>
          {n.label}
        </Link>
      ))}
    </nav>
  );
}

export function ThemeToggle() {
  const flip = () => {
    const next = document.documentElement.dataset.theme === "light" ? "dark" : "light";
    document.documentElement.dataset.theme = next;
    try {
      localStorage.setItem("souk-theme", next);
    } catch {}
  };
  return (
    <button type="button" className="icon" onClick={flip} aria-label="Switch light or dark theme">
      <SunIcon />
    </button>
  );
}

export function MobileTabs() {
  const path = usePathname();
  const cur = (href: string) => (active(path, href) ? "page" : undefined);
  return (
    <nav className="tabs" aria-label="Tabs">
      <Link href="/" aria-current={cur("/")}>
        <HomeIcon />
        Home
      </Link>
      <Link href="/market" aria-current={cur("/market")}>
        <GridIcon />
        Market
      </Link>
      <button type="button" data-agent-sheet>
        <span className="plus">
          <PlusIcon />
        </span>
        Agent
      </button>
      <Link href="/drops" aria-current={cur("/drops")}>
        <DropIcon />
        Drops
      </Link>
      <Link href="/judges" aria-current={cur("/judges")}>
        <ClipIcon />
        Judges
      </Link>
    </nav>
  );
}

function Copy({ text, label = "Copy" }: { text: string; label?: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setDone(true);
          setTimeout(() => setDone(false), 1600);
        } catch {}
      }}
    >
      {done ? "Copied" : label}
    </button>
  );
}

const noSubscribe = () => () => {};

const ASKS = [
  "What's for sale on Souk under 0.05 BNB?",
  "List my Relay #714 on Souk for 0.02 BNB",
  "Mint Souk Genesis for me",
  "Give my AgentBadge #12 to alice.ai on Souk",
  "Launch cat.png on Souk as a free drop of 100, one per person",
];

/** One dialog for the whole site; any element with data-agent-sheet opens it. */
export function AgentSheet({ site }: { site: string }) {
  const [open, setOpen] = useState(false);
  const closeRef = useRef<HTMLButtonElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  const origin = useSyncExternalStore(noSubscribe, () => window.location.origin, () => null);
  const base = site === FALLBACK_SITE && origin ? origin : site;
  const line = `Read ${base}/skill.md and use Souk for me on BNB Chain.`;

  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      const t = (e.target as HTMLElement).closest("[data-agent-sheet]");
      if (t) {
        opener.current = t as HTMLElement;
        setOpen(true);
      }
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("click", onClick);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("click", onClick);
      document.removeEventListener("keydown", onKey);
    };
  }, []);
  useEffect(() => {
    if (open) closeRef.current?.focus();
    else opener.current?.focus();
    document.body.style.overflow = open ? "hidden" : "";
  }, [open]);

  return (
    <div className={`sheet${open ? " open" : ""}`} aria-hidden={!open}>
      <button type="button" className="sheet-back" aria-label="Close" tabIndex={-1} onClick={() => setOpen(false)} />
      <div className="sheet-panel" role="dialog" aria-modal="true" aria-labelledby="sheet-title">
        <button ref={closeRef} type="button" className="icon sheet-x" aria-label="Close" onClick={() => setOpen(false)}>
          <CloseIcon />
        </button>
        <h2 id="sheet-title">Use Souk with your agent</h2>
        <ol>
          <li>Turn on Developer Mode in your Binance Agentic Wallet (Settings, Developer Mode).</li>
          <li>Paste this line to your AI agent.</li>
          <li>Say yes to each transaction it shows you. Nothing moves without your yes.</li>
        </ol>
        <div className="copyline">
          <code>{line}</code>
          <Copy text={line} />
        </div>
        <p className="note">No wallet connection and no keys. Your agent reads one file and sends transactions from your own wallet.</p>
        <div className="chips">
          <Copy text={`${base}/skill.md`} label="Copy skill.md link" />
          <Copy text={`${base}/llms.txt`} label="Copy llms.txt link" />
        </div>
        <p className="note">Then just ask, for example:</p>
        <div className="chips">
          {ASKS.map((a) => (
            <Copy key={a} text={a} label={a} />
          ))}
        </div>
        <p className="note">
          You need an Agent ID (a .ai name), the Agentic Wallet, and an agent that can run baw. <Link href="/agents" onClick={() => setOpen(false)}>Full guide</Link>
        </p>
      </div>
    </div>
  );
}
