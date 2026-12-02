// A drop's state for display, from its on-chain schedule. Pure, so the list and the detail page agree.
export type Sched = { phases: readonly { kind: number; start: bigint }[]; current: { started: boolean; index: number; kind: number } };
type DropLike = { start: bigint; end: bigint; totalMinted: number; maxSupply: number };

export const phaseLabel = (kind: number) => (kind === 1 ? "GTD" : kind === 2 ? "FCFS" : "Main mint");
export const when = (t: bigint) => new Date(Number(t) * 1000).toUTCString().replace(" GMT", " UTC");

export function dropStatus(d: DropLike, s: Sched, now: bigint) {
  const firstOpen = s.phases.length ? s.phases[0].start : d.start;
  if (d.totalMinted >= d.maxSupply) return { kind: "soldout" as const, label: "Sold out" };
  if (d.end !== 0n && now >= d.end) return { kind: "ended" as const, label: "Mint ended" };
  if (now < firstOpen) return { kind: "soon" as const, label: `Opens ${when(firstOpen)}` };
  return { kind: "live" as const, label: s.phases.length ? `${phaseLabel(s.current.kind)} is open now` : "Minting now" };
}
