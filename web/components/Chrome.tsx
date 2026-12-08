"use client";
// The interactive bits of the page frame: nav highlighting, mobile tabs and the "add to agent" sheet.
// Everything else on Souk is rendered on the server.
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { FALLBACK_SITE } from "@/lib/siteUrl";
import { ChestIcon, CloseIcon, DropIcon, GridIcon, HomeIcon, PlusIcon } from "./Icons";

const NAV = [
  { href: "/market", label: "Market" },
  { href: "/barter", label: "Swap" },
  { href: "/drops", label: "Drops" },
  { href: "/campaign", label: "Chests" },
  { href: "/create", label: "Create" },
  { href: "/agents", label: "Agents" },
  { href: "/stats", label: "Analytics" },
];

function active(path: string, href: string) {
  if (href === "/") return path === "/";
  if (href === "/market") return path === "/market" || path.startsWith("/c/") || path === "/sell";
  if (href === "/drops") return path.startsWith("/drops");
  if (href === "/agents") return path === "/agents" || path.startsWith("/shop/");
  return path.startsWith(href);
}

export function NavLinks({ chestsLive = false }: { chestsLive?: boolean }) {
  const path = usePathname();
  return (
    <nav className="nav" aria-label="Main">
      {NAV.map((n) => (
        <Link
          key={n.href}
          href={n.href}
          aria-current={active(path, n.href) ? "page" : undefined}
          className={n.href === "/campaign" && chestsLive ? "nav-live" : undefined}
          title={n.href === "/campaign" && chestsLive ? "Free mint live" : undefined}
        >
          {n.label}
        </Link>
      ))}
    </nav>
  );
}

export function MobileTabs() {
  const path = usePathname();
  const cur = (href: string) => (active(path, href) ? "page" : undefined);
  return (
    <nav className="tabbar" aria-label="Tabs">
      <Link href="/" aria-current={cur("/")}>
        <HomeIcon />
        Home
      </Link>
      <Link href="/market" aria-current={cur("/market")}>
        <GridIcon />
        Market
      </Link>
      <button type="button" className="mid" data-agent-sheet>
        <span className="b">
          <PlusIcon />
        </span>
        Agent
      </button>
      <Link href="/drops" aria-current={cur("/drops")}>
        <DropIcon />
        Drops
      </Link>
      <Link href="/campaign" aria-current={cur("/campaign")}>
        <ChestIcon />
        Chests
      </Link>
    </nav>
  );
}

const noSubscribe = () => () => {};

/** One dialog for the whole site; any element with data-agent-sheet opens it. */
export function AgentSheet({ site }: { site: string }) {
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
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
        <button ref={closeRef} type="button" className="sheet-x" aria-label="Close" onClick={() => setOpen(false)}>
          <CloseIcon />
        </button>
        <h2 id="sheet-title">
          Add Souk to your <em>agent</em>
        </h2>
        <ol>
          <li>Turn on Developer Mode in your Binance Agentic Wallet.</li>
          <li>Paste this line to your agent.</li>
          <li>Say yes to each transaction it shows you.</li>
        </ol>
        <div className="linebox">
          <code>{line}</code>
          <button
            type="button"
            className="btn btn-a sm"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(line);
                setCopied(true);
                setTimeout(() => setCopied(false), 1600);
              } catch {}
            }}
          >
            {copied ? "Copied" : "Copy"}
          </button>
        </div>
        <p className="note">
          No wallet connection, no keys. Needs an Agent ID (a .ai name) and an agent that runs baw.{" "}
          <Link href="/agents" onClick={() => setOpen(false)}>
            Full guide
          </Link>
        </p>
      </div>
    </div>
  );
}
