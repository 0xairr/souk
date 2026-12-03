import Link from "next/link";
import { NftImage } from "./NftImage";

/**
 * Art hung like a gallery piece: a dark frame, a bone mat, and a wall label underneath with a title, a status
 * (dot filled when it's on sale or live) and one line of detail. Links when given an href.
 */
export function Piece({
  href,
  src,
  alt,
  title,
  status,
  on = false,
  meta,
  eager = false,
}: {
  href?: string;
  src: string | null;
  alt: string;
  title: React.ReactNode;
  status?: string;
  on?: boolean;
  meta?: React.ReactNode;
  eager?: boolean;
}) {
  const body = (
    <>
      <div className="frame">
        <div className="mat">
          <NftImage src={src} alt={alt} eager={eager} />
        </div>
      </div>
      <div className="label">
        <div className="t">{title}</div>
        {status ? <div className={`s${on ? " on" : ""}`}>{status}</div> : <span />}
        {meta ? <div className="m">{meta}</div> : null}
      </div>
    </>
  );
  return href ? (
    <Link className="piece" href={href}>
      {body}
    </Link>
  ) : (
    <div className="piece">{body}</div>
  );
}
