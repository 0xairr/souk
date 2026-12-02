import type { CollectionLabel } from "@/lib/prompts";
import { Verified } from "./Verified";
import { AiName } from "./AiName";

/**
 * What Souk can vouch for about a collection. Only the checked hackathon collections are "Verified". A Souk drop is
 * named by its creator, so it shows who made it instead, plus a warning if its name copies a verified collection.
 */
export function CollectionMark({ label }: { label: CollectionLabel | null }) {
  if (label?.kind === "verified") return <Verified />;
  if (label?.kind === "drop") {
    return (
      <p className="note">
        Souk drop by <AiName handle={label.creatorHandle ?? null} />.
        {label.copiesVerified && (
          <span className="unverified"> Not the verified collection with the same name; compare the address.</span>
        )}
        {label.unusualChars && !label.copiesVerified && (
          <span className="unverified"> Its name uses unusual characters that can imitate other names; compare the address.</span>
        )}
      </p>
    );
  }
  return <p className="unverified">Souk hasn&apos;t checked this collection. It could copy a real one; compare the address.</p>;
}
