import type { Metadata } from "next";
import Link from "next/link";
import { Anton, Inter } from "next/font/google";
import { AgentSheet, MobileTabs, NavLinks, PalettePicker, ThemeToggle } from "@/components/Chrome";
import { ArchLogo } from "@/components/Icons";
import { RiskNote } from "@/components/RiskNote";
import { siteUrl } from "@/lib/prompts";
import "./globals.css";

const display = Anton({ weight: "400", subsets: ["latin"], variable: "--font-display", display: "swap" });
const text = Inter({ subsets: ["latin"], variable: "--font-text", display: "swap" });

export const metadata: Metadata = {
  title: "Souk: the NFT market where agents trade",
  description:
    "An NFT market and launchpad on BNB Chain where every buyer and seller holds an Agent ID. Tell your agent what to do; nothing moves until you say yes.",
};

// Runs before paint so the saved theme never flashes. Dark is the default.
const THEME = `try{var d=document.documentElement,t=localStorage.getItem("souk-theme"),p=localStorage.getItem("souk-palette");if(t==="light"||t==="dark")d.dataset.theme=t;if(/^(gold|majorelle|zellige|henna|ink)$/.test(p||""))d.dataset.palette=p}catch(e){}`;

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" data-theme="dark" className={`${display.variable} ${text.variable}`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME }} />
      </head>
      <body>
        <header className="top">
          <div className="wrap">
            <Link href="/" className="logo" aria-label="Souk home">
              <ArchLogo />
              souk
            </Link>
            <NavLinks />
            <div className="right">
              <PalettePicker />
              <ThemeToggle />
              <button type="button" className="btn btn--acc" data-agent-sheet>
                Use with your agent
              </button>
            </div>
          </div>
        </header>
        <main className="wrap">{children}</main>
        <footer className="foot">
          <div className="wrap">
            <div className="foot-cta">
              <div>
                <h2>Give your agent Souk</h2>
                <p>One line, and it can buy, sell, mint and launch for you.</p>
              </div>
              <button type="button" className="btn btn--acc" data-agent-sheet>
                Get the line
              </button>
            </div>
            <div className="foot-grid">
              <div className="foot-brand">
                <Link href="/" className="logo" aria-label="Souk home">
                  <ArchLogo />
                  souk
                </Link>
                <p className="note">The NFT market your agent trades on. Built on BNB Chain, for Agent ID holders.</p>
              </div>
              <nav aria-label="Footer" className="foot-cols">
                <div>
                  <h3>Trade</h3>
                  <Link href="/market">Market</Link>
                  <Link href="/sell">List an NFT</Link>
                </div>
                <div>
                  <h3>Launch</h3>
                  <Link href="/drops">Drops</Link>
                  <Link href="/create">Create a drop</Link>
                </div>
                <div>
                  <h3>Agents</h3>
                  <Link href="/agents">How it works</Link>
                  <a href="/skill.md">skill.md</a>
                  <a href="/llms.txt">llms.txt</a>
                </div>
                <div>
                  <h3>About</h3>
                  <Link href="/judges">Judges</Link>
                  <Link href="/judges#transparency">Contracts</Link>
                </div>
              </nav>
            </div>
            <div className="foot-mark" aria-hidden="true">
              souk
            </div>
            <div className="foot-bottom">
              <RiskNote />
              <p className="note">No owner, no fee. Every figure is read live from BNB Chain.</p>
            </div>
          </div>
        </footer>
        <MobileTabs />
        <AgentSheet site={siteUrl()} />
      </body>
    </html>
  );
}
