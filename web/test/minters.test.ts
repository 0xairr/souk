import { describe, expect, it } from "vitest";
import { zeroAddress, type Address } from "viem";
import { chestCandidates, chestMinterSet, dropMintList } from "../lib/minters";

const A = "0x00000000000000000000000000000000000000aa" as Address;
const B = "0x00000000000000000000000000000000000000bb" as Address;
const C = "0x00000000000000000000000000000000000000cc" as Address;
const D = "0x00000000000000000000000000000000000000dd" as Address;

// The bug: public BSC RPCs keep only ~100k blocks of logs (~12-15 h at 0.45 s blocks) and return
// nothing, not an error, for anything older. The log scan from the chest deploy block found no one,
// so /stats showed 6 "Agent IDs used Souk" beside 86 chest mints. State does not expire.
describe("chest minters come from contract state, logs only help find them", () => {
  it("collects every current holder and every logged minter once, lowercased, without the zero address", () => {
    const got = chestCandidates([A, A.toUpperCase().replace("0X", "0x"), zeroAddress], [{ to: B }]);
    expect(got.sort()).toEqual([A, B].sort());
  });

  it("counts a holder only if the contract says they minted a public chest", () => {
    const minted = new Map([[A, true], [B, false]]); // B bought their chest; they never minted
    expect(chestMinterSet([A, B], minted, [])).toEqual([A]);
  });

  // Someone who minted and then sold is no longer a holder; a log still names them while it lasts.
  it("finds a minter who sold, through the logs, but only on the contract's word", () => {
    const minted = new Map([[C, true], [D, false]]);
    expect(chestMinterSet([C, D], minted, []).sort()).toEqual([C]);
  });

  it("counts claimers from the logs, and never the team mint", () => {
    const minted = new Map<Address, boolean>();
    const got = chestMinterSet([], minted, [
      { to: A, kind: 2 },
      { to: B, kind: 1 },
    ]);
    expect(got).toEqual([A]);
  });
});

describe("drop mints come from mintedBy, one entry per token minted", () => {
  it("repeats each minter by their own mint count and drops anyone who minted nothing", () => {
    const mintedBy = new Map<Address, bigint>([[A, 2n], [B, 0n], [C, 1n]]);
    expect(dropMintList([A, B, C], mintedBy)).toEqual([A, A, C]);
  });
});
