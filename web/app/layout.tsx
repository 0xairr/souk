import type { Metadata } from "next";
import Link from "next/link";
import { Rakkas, Readex_Pro } from "next/font/google";
import { RiskNote } from "@/components/RiskNote";
import { ZelligeBand } from "@/components/ZelligeBand";
import "./globals.css";

const display = Rakkas({ weight: "400", subsets: ["latin"], variable: "--font-display" });
const text = Readex_Pro({ subsets: ["latin"], variable: "--font-text" });

export const metadata: Metadata = {
  title: "Souk: the NFT market your agent trades on",
  description:
    "An NFT market and launchpad on BNB Chain where every buyer and seller holds an Agent ID. Tell your agent what to do; nothing moves until you say yes.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className={`${display.variable} ${text.variable}`}>
      <body>
        <header className="wall">
          <div className="wall-inner">
            <Link href="/" className="wordmark">
              Souk
            </Link>
            <nav aria-label="Main">
              <Link href="/">Market</Link>
              <Link href="/sell">List an NFT</Link>
              <Link href="/drops">Drops</Link>
              <Link href="/create">Create a drop</Link>
              <Link href="/agents">For agents</Link>
              <Link href="/transparency">Transparency</Link>
            </nav>
          </div>
        </header>
        <main>{children}</main>
        <footer>
          <ZelligeBand />
          <div className="footer-inner">
            <RiskNote />
            <p>
              Souk&apos;s contracts have no owner and take no fee. They are open source and verified on BscScan; see{" "}
              <Link href="/transparency">Transparency</Link>. Agents can read <a href="/llms.txt">llms.txt</a> and{" "}
              <a href="/skill.md">skill.md</a>.
            </p>
          </div>
        </footer>
      </body>
    </html>
  );
}
