/** How much of a drop is minted: a thin bar and the count. */
export function Meter({ minted, max }: { minted: number; max: number }) {
  const pct = Math.min(100, Math.round((minted / max) * 100));
  return (
    <>
      <div className="meter" role="progressbar" aria-label="Minted" aria-valuemin={0} aria-valuemax={max} aria-valuenow={minted}>
        <i style={{ width: `${pct}%` }} />
      </div>
      <div className="mrow">
        <span>{`${minted.toLocaleString("en")} of ${max.toLocaleString("en")} minted`}</span>
        <span>{pct}%</span>
      </div>
    </>
  );
}
