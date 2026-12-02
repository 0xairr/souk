import Link from "next/link";
import { short } from "@/lib/data";

/** A person on Souk: their .ai name linking to their stall, or a short address if they have no name. */
export function AiName({ handle, address }: { handle: string | null; address?: string }) {
  if (handle) return <Link href={`/shop/${handle}`}>{`${handle}.ai`}</Link>;
  return <span>{address ? short(address) : "unknown"}</span>;
}
