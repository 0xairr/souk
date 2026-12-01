import { RISK_WARNING } from "@/lib/plan";

export function RiskNote() {
  return <p className="risk">{RISK_WARNING}</p>;
}

export function EscrowNote() {
  return <p className="note">A listed NFT sits in the Souk contract, not your wallet, until it sells or you cancel.</p>;
}
