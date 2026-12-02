import Link from "next/link";
import { short } from "@/lib/data";

/** A person on Souk: their .ai name linking to their shop, or a short address if they have no name. */
export function AiName({ handle, address, avatar = false }: { handle: string | null; address?: string; avatar?: boolean }) {
  if (handle) {
    return (
      <Link className="who" href={`/shop/${handle}`}>
        {avatar && <span className="avatar">{handle[0]}</span>}
        {`${handle}.ai`}
      </Link>
    );
  }
  return <span className="who">{address ? short(address) : "unknown"}</span>;
}
