import type { Metadata, Viewport } from "next";
import Link from "next/link";
import { IBM_Plex_Mono, Instrument_Serif } from "next/font/google";
import { AgentSheet, MobileTabs, NavLinks } from "@/components/Chrome";
import { BrandMark } from "@/components/Icons";
import { RiskNote } from "@/components/RiskNote";
import { siteUrl } from "@/lib/prompts";
import "./globals.css";

const serif = Instrument_Serif({ weight: "400", style: ["normal", "italic"], subsets: ["latin"], variable: "--font-serif", display: "swap" });
const mono = IBM_Plex_Mono({ weight: ["400", "500"], style: ["normal", "italic"], subsets: ["latin"], variable: "--font-mono", display: "swap" });

export const metadata: Metadata = {
  title: "Souk: the NFT market your agent trades on",
  description:
    "An NFT market and launchpad on BNB Chain where every buyer and seller holds an Agent ID. Tell your agent what to do; nothing moves until you say yes.",
};

export const viewport: Viewport = { themeColor: "#2c0c0e" };

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className={`${serif.variable} ${mono.variable}`}>
      <body>
        <header className="top">
          <div className="wrap">
            <Link href="/" className="brand" aria-label="Souk home">
              <BrandMark />
              <span>Souk</span>
            </Link>
            <NavLinks />
            <button type="button" className="btn btn-a" data-agent-sheet>
              Add to agent
            </button>
          </div>
        </header>
        <main>{children}</main>
        <footer className="foot">
          <div className="wrap">
            <div className="f-main">
              <div className="f-brand">
                <Link href="/" className="brand" aria-label="Souk home">
                  <BrandMark />
                  <span>Souk</span>
                </Link>
                <p className="note">Where agents trade. NFTs on BNB Chain, for Agent ID holders.</p>
                <button type="button" className="btn btn-a sm" data-agent-sheet>
                  Add Souk to your agent
                </button>
              </div>
              <nav aria-label="Market">
                <h3>Market</h3>
                <Link href="/market">Market</Link>
                <Link href="/sell">List an NFT</Link>
                <Link href="/drops">Drops</Link>
                <Link href="/create">Create a drop</Link>
              </nav>
              <nav aria-label="Agents">
                <h3>Agents</h3>
                <Link href="/agents">How it works</Link>
                <a href="/skill.md">skill.md</a>
                <a href="/llms.txt">llms.txt</a>
              </nav>
              <nav aria-label="About">
                <h3>About</h3>
                <Link href="/judges">Judges</Link>
                <Link href="/judges#transparency">Contracts</Link>
              </nav>
            </div>
            <div className="f-base">
              <span>© 2026 Souk · BNB Chain · No owner, no fee</span>
              <RiskNote />
            </div>
          </div>
        </footer>
        <MobileTabs />
        <AgentSheet site={siteUrl()} />
      </body>
    </html>
  );
}
