/** An NFT inside a horseshoe-arch frame. Images load only through <img>, so SVG art can never run script on Souk. */
export function NftImage({ src, alt, size = "card" }: { src: string | null; alt: string; size?: "card" | "large" }) {
  return (
    <div className={`arch arch-${size}`}>
      <div className="arch-inner">
        {src ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={src} alt={alt} loading="lazy" referrerPolicy="no-referrer" />
        ) : (
          <svg className="arch-empty" viewBox="0 0 40 40" role="img" aria-label={`${alt} (no image)`}>
            <rect x="12" y="12" width="16" height="16" />
            <rect x="12" y="12" width="16" height="16" transform="rotate(45 20 20)" />
          </svg>
        )}
      </div>
    </div>
  );
}
