// Art uploads for the launchpad. The browser (or an agent with curl) uploads straight to Pinata with a
// one-minute signed link limited to one image type and size, so files never pass through our server.
// Uploads need no Agent ID; a daily job unpins anything no on-chain drop uses within 48 hours.
import { PinataSDK } from "pinata";

export const ALLOWED_TYPES = ["image/png", "image/jpeg", "image/gif", "image/webp", "image/svg+xml"] as const;
export const MAX_BYTES = 5 * 1024 * 1024;
const KEEP_UNUSED_MS = 48 * 3_600_000;
/** A run that wants to unpin more than this stops and deletes nothing: that many orphans means something is wrong. */
export const MAX_UNPIN_PER_RUN = 25;

export type UploadCheck =
  | { ok: true; type: (typeof ALLOWED_TYPES)[number]; size: number }
  | { ok: false; status: 400 | 413 | 415; error: string };

export function checkUploadRequest(r: { type?: unknown; size?: unknown }): UploadCheck {
  if (typeof r.size !== "number" || !Number.isInteger(r.size) || r.size <= 0) {
    return { ok: false, status: 400, error: "size must be the file size in bytes" };
  }
  if (typeof r.type !== "string" || !(ALLOWED_TYPES as readonly string[]).includes(r.type)) {
    return { ok: false, status: 415, error: `Only images: ${ALLOWED_TYPES.join(", ")}` };
  }
  if (r.size > MAX_BYTES) return { ok: false, status: 413, error: "Images can be at most 5 MB" };
  return { ok: true, type: r.type as (typeof ALLOWED_TYPES)[number], size: r.size };
}

/** In-memory sliding window per IP (per server instance). Returns true if the request is allowed. */
export function createRateLimiter(limit = 10, windowMs = 10 * 60_000) {
  const hits = new Map<string, number[]>();
  return (ip: string, now = Date.now()): boolean => {
    const recent = (hits.get(ip) ?? []).filter((t) => now - t < windowMs);
    if (recent.length >= limit) {
      hits.set(ip, recent);
      return false;
    }
    recent.push(now);
    hits.set(ip, recent);
    return true;
  };
}

export type PinnedFile = { id: string; cid: string; createdAt: number | string };

export type PinataLike = {
  createSignedURL(o: { expires: number; mimeTypes: string[]; maxFileSize: number; name: string; keyvalues: Record<string, string> }): Promise<string>;
  listSoukFiles(): Promise<PinnedFile[]>;
  delete(ids: string[]): Promise<unknown>;
};

/** The real Pinata client, or null when uploads aren't configured (PINATA_JWT unset). */
export function pinataClient(env: Record<string, string | undefined> = process.env): PinataLike | null {
  if (!env.PINATA_JWT) return null;
  const sdk = new PinataSDK({ pinataJwt: env.PINATA_JWT, pinataGateway: env.PINATA_GATEWAY });
  return {
    createSignedURL: (o) => sdk.upload.public.createSignedURL(o),
    async listSoukFiles() {
      const out: PinnedFile[] = [];
      for await (const f of sdk.files.public.list().keyvalues({ souk: "1" })) {
        out.push({ id: f.id, cid: f.cid, createdAt: f.created_at });
      }
      return out;
    },
    delete: (ids) => sdk.files.public.delete(ids),
  };
}

export function issueUploadUrl(pinata: Pick<PinataLike, "createSignedURL">, r: { type: string; size: number; name: string }) {
  return pinata.createSignedURL({
    expires: 60,
    mimeTypes: [r.type],
    maxFileSize: r.size,
    name: r.name,
    keyvalues: { souk: "1" },
  });
}

/** Ids of uploads older than 48 h whose CID no drop image uses (`ipfs://<cid>` exactly, or a folder `ipfs://<cid>/...`). */
export function selectUnused(pinned: PinnedFile[], dropImages: string[], now: number): string[] {
  const paths = dropImages.filter((img) => img.startsWith("ipfs://")).map((img) => img.slice(7).replace(/^ipfs\//, ""));
  const used = (cid: string) => paths.some((p) => p === cid || p.startsWith(`${cid}/`));
  return pinned
    .filter((f) => f.cid !== "pending" && now - new Date(f.createdAt).getTime() > KEEP_UNUSED_MS && !used(f.cid))
    .map((f) => f.id);
}

export async function cleanup(pinata: Pick<PinataLike, "listSoukFiles" | "delete">, dropImages: string[], now = Date.now()) {
  const ids = selectUnused(await pinata.listSoukFiles(), dropImages, now);
  if (ids.length > MAX_UNPIN_PER_RUN) {
    throw new Error(`refusing to unpin ${ids.length} files in one run (limit ${MAX_UNPIN_PER_RUN}); check by hand`);
  }
  if (ids.length) await pinata.delete(ids);
  return ids;
}
