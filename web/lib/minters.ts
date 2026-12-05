// Who minted, worked out from contract state rather than event logs.
//
// Public BSC RPCs keep only the last ~100k blocks of logs - about 12-15 hours at 0.45 s blocks - and
// answer an older range with an empty list, not an error. A log scan from a contract's deploy block
// therefore found almost no one once the contract was a day old: /stats showed 6 "Agent IDs used
// Souk" beside 86 chest mints. Contract state does not expire, so it decides who counts; logs, while
// they last, only help find candidates who no longer hold a token. Nobody can be counted on a log alone
// for a public mint, so these numbers can be low but never inflated.
import { zeroAddress, type Address } from "viem";

const lc = (a: string) => a.toLowerCase() as Address;

/** Everyone worth asking the chest contract about: current holders and anyone the logs still name. */
export function chestCandidates(holders: string[], logMinters: { to: string }[]): Address[] {
  const out = new Set<Address>();
  for (const a of [...holders, ...logMinters.map((m) => m.to)]) {
    if (a && lc(a) !== zeroAddress) out.add(lc(a));
  }
  return [...out];
}

/**
 * Distinct people who minted a public chest or claimed one. Public minters are whoever the contract's
 * `mintedPublic` says; claimers come from the logs, because the contract keeps no list of them, so a
 * claim older than the RPC's log window can be missed. Team mints (kind 1) never count.
 */
export function chestMinterSet(
  candidates: Address[],
  mintedPublic: Map<Address, boolean>,
  logMinters: { to: string; kind: number }[],
): Address[] {
  const out = new Set<Address>();
  for (const a of candidates) if (mintedPublic.get(lc(a))) out.add(lc(a));
  for (const m of logMinters) if (m.kind === 2) out.add(lc(m.to));
  return [...out];
}

/** One entry per token minted, from each candidate's own `mintedBy` count on the drop. */
export function dropMintList(candidates: Address[], mintedBy: Map<Address, bigint>): Address[] {
  const out: Address[] = [];
  for (const a of candidates) {
    const n = mintedBy.get(lc(a)) ?? 0n;
    for (let i = 0n; i < n; i++) out.push(lc(a));
  }
  return out;
}
