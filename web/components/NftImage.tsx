/** An NFT in Souk's arch frame. Images load only through <img>, so SVG art can never run script on Souk. */
export function NftImage({ src, alt, size = "card", eager = false }: { src: string | null; alt: string; size?: "card" | "large"; eager?: boolean }) {
  return (
    <span className={`art${size === "card" ? " art--square" : ""}`}>
      {src ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={src} alt={alt} loading={eager ? "eager" : "lazy"} decoding="async" referrerPolicy="no-referrer" />
      ) : (
        <span className="ph" role="img" aria-label={`${alt} (no image)`}>
          <svg viewBox="0 0 40 40" fill="currentColor" aria-hidden="true">
            <rect x="12" y="12" width="16" height="16" />
            <rect x="12" y="12" width="16" height="16" transform="rotate(45 20 20)" />
          </svg>
        </span>
      )}
    </span>
  );
}
