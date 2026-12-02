import Link from "next/link";
import { AgentPrompt } from "@/components/AgentPrompt";
import { EscrowNote } from "@/components/RiskNote";
import { VERIFIED } from "@/lib/config";
import { agentPrompt } from "@/lib/prompts";

export const metadata = { title: "List an NFT on Souk" };

/** List any ERC-721 on BNB Chain: a verified hackathon collection or any other. */
export default function SellPage() {
  return (
    <>
      <div className="page-head">
        <h1>List an NFT</h1>
        <p className="lede">
          Any NFT on BNB Chain can be listed on Souk, not only the collections below. Paste the collection&apos;s contract address, the
          token number and your price, then give the sentence to your agent.
        </p>
      </div>

      <div className="jg">
        <div className="stack">
          <AgentPrompt
            title="List my NFT"
            prompt={agentPrompt("List my NFT #TOKEN_ID from the collection at COLLECTION for PRICE BNB", "list", {
              collection: "COLLECTION",
              tokenId: "TOKEN_ID",
              price: "PRICE",
            })}
            fields={[
              {
                token: "COLLECTION",
                label: "Collection contract address",
                hint: "0x…",
                kind: "address",
              },
              {
                token: "TOKEN_ID",
                label: "Token number",
                hint: "714",
                kind: "int",
              },
              {
                token: "PRICE",
                label: "Price in BNB",
                hint: "0.02",
                kind: "bnb",
              },
            ]}
          />
          <EscrowNote />
          <p className="note">
            Don&apos;t know the address or number? Ask your agent: &quot;what NFTs do I hold?&quot; It can use Souk&apos;s{" "}
            <a href="/agents">holdings API</a> for the collections on the right, or BscScan for any other.
          </p>
        </div>
        <div className="panel stack">
          <h2>Collections Souk has checked</h2>
          <p>
            These are shown on the home page. NFTs from any other collection are listed the same way and appear on their collection page
            with a warning that Souk hasn&apos;t checked them.
          </p>
          <ul className="plain">
            {VERIFIED.map((v) => (
              <li key={v.address}>
                <Link href={`/c/${v.address}`}>{v.name}</Link> <span className="note addr">{v.address}</span>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </>
  );
}
