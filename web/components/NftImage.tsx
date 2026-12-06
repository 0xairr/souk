"use client";

import { useEffect, useRef, useState } from "react";

/**
 * An NFT's art. Images load only through <img>, so SVG art can never run script on Souk. Art that is missing or
 * fails to load (an unpinned IPFS file, a dead gateway) shows Souk's placeholder mark, never a broken-image icon.
 */
export function NftImage({ src, alt, eager = false }: { src: string | null; alt: string; eager?: boolean }) {
  const [failed, setFailed] = useState(false);
  const img = useRef<HTMLImageElement>(null);
  useEffect(() => {
    // the server-rendered <img> can fail before React attaches onError; a finished load with no pixels is that case
    const el = img.current;
    if (el?.complete && el.naturalWidth === 0) setFailed(true);
  }, [src]);

  return (
    <span className="art">
      {src && !failed ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img ref={img} src={src} alt={alt} loading={eager ? "eager" : "lazy"} decoding="async" referrerPolicy="no-referrer" onError={() => setFailed(true)} />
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
