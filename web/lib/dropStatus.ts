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

/** The next real deadline worth counting down to: opening, the end of a GTD/FCFS phase, or the mint's end. */
export function dropDeadline(d: DropLike, s: Sched, now: bigint): { label: string; at: bigint } | null {
  const st = dropStatus(d, s, now);
  if (st.kind === "soldout" || st.kind === "ended") return null;
  const firstOpen = s.phases.length ? s.phases[0].start : d.start;
  if (st.kind === "soon") return { label: "Opens in", at: firstOpen };
  const i = s.current.index;
  if (i < s.phases.length) {
    const next = i + 1 < s.phases.length ? s.phases[i + 1].start : d.start;
    return { label: `${phaseLabel(s.current.kind)} ends in`, at: next };
  }
  return d.end !== 0n ? { label: "Ends in", at: d.end } : null;
}

/** "6d 3h", "4h 12m" or "9m": how long until `to`. */
export function timeLeft(to: bigint, now: bigint): string {
  const s = Number(to > now ? to - now : 0n);
  const d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60);
  return d ? `${d}d ${h}h` : h ? `${h}h ${m}m` : `${m}m`;
}
