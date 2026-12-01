// Image and metadata resolution. Server-side fetches go ONLY to verified collections and Souk drops (whose
// metadata is on-chain anyway), so a hostile collection can never make our server fetch an arbitrary URL.
import type { Address } from "viem";
import { erc721Abi, soukLaunchpadAbi } from "./abi";
import type { ReaderCtx } from "./chain";

const META_TIMEOUT_MS = 3_000;
const META_MAX_BYTES = 256 * 1024;

export type TokenMeta = {
  name: string | null;
  image: string | null;
  attributes: { trait_type: string; value: string | number }[];
};

/** What an <img> on Souk should load: IPFS goes through Souk's cached, sandboxed image route; https and data:image as is. */
export function displayUri(uri: string): string | null {
  const u = (uri ?? "").trim();
  if (u.startsWith("ipfs://")) {
    let path = u.slice("ipfs://".length);
    if (path.startsWith("ipfs/")) path = path.slice("ipfs/".length);
    return path ? `/api/img/${path}` : null;
  }
  return resolveUri(u);
}

/** A URI that is safe to fetch or show: data:image/*, ipfs:// (via the gateway) or https://. Else null. */
export function resolveUri(uri: string, gateway = process.env.PINATA_GATEWAY || "ipfs.io"): string | null {
  const u = (uri ?? "").trim();
  if (u.startsWith("data:image/")) return u;
  if (u.startsWith("ipfs://")) {
    let path = u.slice("ipfs://".length);
    if (path.startsWith("ipfs/")) path = path.slice("ipfs/".length);
    return path ? `https://${gateway}/ipfs/${path}` : null;
  }
  if (u.startsWith("https://")) return u;
  return null;
}

type MetaOpts = { gateway?: string; fetchImpl?: typeof fetch };

export async function tokenMeta(
  ctx: ReaderCtx,
  collection: Address,
  tokenId: bigint,
  opts: MetaOpts = {},
): Promise<TokenMeta | null> {
  const c = collection.toLowerCase();
  const verified = ctx.verified.some((v) => v.address === c);
  if (!verified) {
    const isDrop = await ctx.client.readContract({
      address: ctx.launchpad,
      abi: soukLaunchpadAbi,
      functionName: "isDrop",
      args: [collection],
    });
    if (!isDrop) return null;
  }

  let uri: string;
  try {
    uri = await ctx.client.readContract({ address: collection, abi: erc721Abi, functionName: "tokenURI", args: [tokenId] });
  } catch {
    return null;
  }
  const json = await loadJson(uri, opts);
  return json ? normalise(json) : null;
}

async function loadJson(uri: string, opts: MetaOpts): Promise<unknown> {
  try {
    if (uri.startsWith("data:application/json;base64,")) {
      return JSON.parse(Buffer.from(uri.slice("data:application/json;base64,".length), "base64").toString("utf8"));
    }
    if (uri.startsWith("data:application/json,")) {
      return JSON.parse(decodeURIComponent(uri.slice("data:application/json,".length)));
    }
    const url = resolveUri(uri, opts.gateway);
    if (!url || url.startsWith("data:")) return null;
    const res = await (opts.fetchImpl ?? fetch)(url, { signal: AbortSignal.timeout(META_TIMEOUT_MS) });
    if (!res.ok || Number(res.headers.get("content-length") ?? 0) > META_MAX_BYTES) return null;
    const buf = await res.arrayBuffer();
    if (buf.byteLength > META_MAX_BYTES) return null;
    return JSON.parse(new TextDecoder().decode(buf));
  } catch {
    return null;
  }
}

function normalise(raw: unknown): TokenMeta {
  const o = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const attrs = Array.isArray(o.attributes) ? o.attributes : [];
  return {
    name: typeof o.name === "string" ? o.name : null,
    image: typeof o.image === "string" ? displayUri(o.image) : null,
    attributes: attrs
      .filter(
        (a): a is { trait_type: string; value: string | number } =>
          !!a && typeof a.trait_type === "string" && (typeof a.value === "string" || typeof a.value === "number"),
      )
      .map((a) => ({ trait_type: a.trait_type, value: a.value })),
  };
}
