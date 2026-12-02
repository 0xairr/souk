/** An eight-point zellige star: one of the hackathon collections Souk has checked. Souk drops show their creator instead. */
export function Verified() {
  return (
    <span className="verified">
      <svg viewBox="0 0 20 20" aria-hidden="true" width="14" height="14">
        <rect x="4" y="4" width="12" height="12" />
        <rect x="4" y="4" width="12" height="12" transform="rotate(45 10 10)" />
      </svg>
      Verified
    </span>
  );
}
