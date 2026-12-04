import { StarMark } from "./Icons";

/** One of the hackathon collections Souk has checked. Souk drops show their creator instead. */
export function Verified() {
  return (
    <span className="badge">
      <StarMark />
      Top collection
    </span>
  );
}
