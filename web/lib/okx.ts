// Floor, owners and cover image for Souk's top collections, from OKX's public NFT ranking for BNB Chain (the
// feed web3.okx.com/nft itself uses). It is undocumented, so every read is optional: if it fails or a collection
// is missing, Souk simply shows no outside floor. Cached for 10 minutes per server instance.
import { VERIFIED } from "./config";

const RANK_URL = "https://web3.okx.com/priapi/v1/nft/project-rank?timeType=3&chain=56&page=1&pageSize=50&noWash=1&certificateFlag=1";
const TTL_MS = 10 * 60_000;

export type OkxStats = { floorBnb: number | null; owners: number | null; image: string | null; url: string };

type RankRow = { collectionName?: string; floorNativePrice?: { price?: string | number }; owners?: number; image?: string };

let cache: { at: number; bySlug: Map<string, RankRow> } | null = null;

async function rank(): Promise<Map<string, RankRow>> {
  if (cache && Date.now() - cache.at < TTL_MS) return cache.bySlug;
  try {
    const res = await fetch(`${RANK_URL}&t=${Date.now()}`, {
      headers: { "user-agent": "Mozilla/5.0 (compatible; souk/1.0)", accept: "application/json" },
      signal: AbortSignal.timeout(4_000),
    });
    const j = (await res.json()) as { data?: { list?: RankRow[] } };
    const bySlug = new Map((j.data?.list ?? []).filter((r) => r.collectionName).map((r) => [r.collectionName!, r]));
    cache = { at: Date.now(), bySlug };
    return bySlug;
  } catch {
    return cache?.bySlug ?? new Map(); // keep the last good answer if OKX is down
  }
}

/** OKX's numbers for one collection slug, or null when OKX doesn't list it right now. */
export async function okxStats(slug: string | undefined): Promise<OkxStats | null> {
  if (!slug) return null;
  const r = (await rank()).get(slug);
  if (!r) return null;
  const floor = Number(r.floorNativePrice?.price);
  return {
    floorBnb: Number.isFinite(floor) && floor > 0 ? floor : null,
    owners: typeof r.owners === "number" ? r.owners : null,
    image: typeof r.image === "string" && r.image.startsWith("https://") ? r.image : null,
    url: `https://web3.okx.com/nft/collection/bsc/${slug}`,
  };
}

/** OKX numbers for a top collection by contract address, or null for any other collection. */
export function collectionOkx(address: string): Promise<OkxStats | null> {
  return okxStats(VERIFIED.find((v) => v.address === address.toLowerCase())?.okx);
}

/** "0.3 BNB", "0.059 BNB": up to 4 significant digits, no trailing zeros. */
export const fmtBnb = (n: number) => `${Number(n.toPrecision(4))} BNB`;
