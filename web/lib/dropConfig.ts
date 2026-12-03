// The create-a-drop form's checks. They mirror SoukDrop's BadConfig rules so a creator sees a problem before their
// agent spends a preview on it. The plan API and the contract remain the real gate.

export type DropForm = {
  name: string;
  symbol: string;
  description: string;
  image: string;
  imageExt: string;
  perTokenImage: boolean;
  maxSupply: number;
  perPerson: number;
  price: string; // BNB, decimal
  start?: number; // unix seconds; absent = at creation
  end?: number; // unix seconds; absent = no end
  allowlist: string[]; // .ai names without ".ai"
  phases?: PhaseForm[]; // optional early phases before `start`: GTD (only first) and/or FCFS
  reserve?: number; // tokens only the creator can mint (free, any time); public mints can't use them
  revealable?: boolean; // the creator may replace the art once (reveal); default false = art never changes
};

export type PhaseForm = { kind: "gtd" | "fcfs"; start: number; price: string; perPerson: number; names: string[] };

export type FieldError = { field: keyof DropForm; message: string };

/** SoukDrop.MAX_IMAGE and SoukDrop.MAX_ALLOWLIST: together they keep any valid drop under the wallet's 15M gas. */
export const MAX_IMAGE_BYTES = 6144;
export const MAX_NAMES = 200;
/** A list entry: a .ai name without ".ai", or a 0x wallet address (minting still needs an Agent ID). */
export const LIST_ENTRY = /^([a-z0-9]{1,64}|0x[0-9a-f]{40})$/;
/** Only a full 42-character address is a wallet; anything else (even "0x1234") is a .ai name. */
export const IS_WALLET = /^0x[0-9a-f]{40}$/;
const DATA_URI_PREFIX = "data:image/svg+xml;base64,".length;
/** The largest SVG file whose base64 data URI still fits in MAX_IMAGE_BYTES (4,587 bytes). */
export const ON_CHAIN_SVG_CAP = Math.floor((MAX_IMAGE_BYTES - DATA_URI_PREFIX) / 4) * 3;

const bytes = (s: string) => new TextEncoder().encode(s).length;
/** Printable ASCII without `"` or `\`, exactly what SoukDrop accepts. */
const clean = (s: string) => !/[^\x20-\x7e]|["\\]/.test(s);

export function checkDropConfig(c: DropForm, now = Math.floor(Date.now() / 1000)): FieldError[] {
  const errs: FieldError[] = [];
  const text = (field: keyof DropForm, v: string, min: number, max: number, what: string) => {
    if (bytes(v) < min || bytes(v) > max || !clean(v)) errs.push({ field, message: what });
  };
  text("name", c.name, 1, 64, "Use 1-64 characters without quotes, backslashes or line breaks.");
  text("symbol", c.symbol, 1, 16, "Use 1-16 characters without quotes, backslashes or line breaks.");
  text("description", c.description, 0, 1000, "Use at most 1000 characters without quotes, backslashes or line breaks.");

  const img = c.image.trim();
  const imageOk =
    bytes(img) >= 1 &&
    bytes(img) <= MAX_IMAGE_BYTES &&
    clean(img) &&
    (c.perTokenImage ? img.startsWith("ipfs://") && img.endsWith("/") : img.startsWith("ipfs://") || img.startsWith("data:image/"));
  if (!imageOk) {
    errs.push({
      field: "image",
      message: c.perTokenImage ? "Use an ipfs:// folder link ending in /." : "Upload an image, or use an ipfs:// link or a data:image/ URI.",
    });
  }
  if (c.perTokenImage) {
    if (bytes(c.imageExt) < 2 || bytes(c.imageExt) > 8 || !c.imageExt.startsWith(".") || !clean(c.imageExt)) {
      errs.push({ field: "imageExt", message: "Give the file extension of the images, like .png." });
    }
  } else if (c.imageExt !== "") {
    errs.push({ field: "imageExt", message: "A single-image drop has no extension." });
  }

  const supplyOk = Number.isInteger(c.maxSupply) && c.maxSupply >= 1 && c.maxSupply <= 100_000;
  if (!supplyOk) errs.push({ field: "maxSupply", message: "Use 1 to 100,000." });
  const perCap = supplyOk ? Math.min(100, c.maxSupply) : 100;
  if (!Number.isInteger(c.perPerson) || c.perPerson < 1 || c.perPerson > perCap) {
    errs.push({ field: "perPerson", message: "Use 1 to 100, and no more than the supply." });
  }
  const reserve = c.reserve ?? 0;
  if (!Number.isInteger(reserve) || reserve < 0 || (supplyOk && reserve > c.maxSupply)) {
    errs.push({ field: "reserve", message: "The team reserve must be 0 up to the supply." });
  }
  if (!/^\d{1,12}(\.\d{1,18})?$/.test(c.price)) errs.push({ field: "price", message: "Use an amount in BNB, like 0.01, or 0 for free." });
  if (c.allowlist.length > MAX_NAMES || c.allowlist.some((h) => !LIST_ENTRY.test(h))) {
    errs.push({ field: "allowlist", message: `Use up to ${MAX_NAMES} .ai names or 0x wallet addresses.` });
  }
  if (c.end !== undefined && c.end <= (c.start ?? now)) errs.push({ field: "end", message: "The end must be after the start." });

  const phases = c.phases ?? [];
  if (phases.length) {
    if (c.start === undefined) errs.push({ field: "start", message: "With GTD or FCFS phases, set when the public mint starts." });
    const bad = (message: string) => errs.push({ field: "phases", message });
    if (phases.length > 2) bad("At most two phases: GTD, then FCFS.");
    phases.forEach((ph, i) => {
      const name = ph.kind === "gtd" ? "GTD" : "FCFS";
      if (ph.kind === "gtd" && i !== 0) bad("GTD has to be the first phase.");
      if (!Number.isFinite(ph.start)) bad(`Set when ${name} starts.`);
      else if (i > 0 && ph.start < phases[i - 1].start + 600) bad(`${name} must start at least 10 minutes after the phase before it.`);
      if (c.start !== undefined && ph.start + 600 > c.start) bad(`${name} must start at least 10 minutes before the public mint.`);
      if (!/^\d{1,12}(\.\d{1,18})?$/.test(ph.price)) bad(`${name} price must be an amount in BNB, or 0.`);
      if (!Number.isInteger(ph.perPerson) || ph.perPerson < 1 || ph.perPerson > Math.min(100, c.maxSupply || 100)) {
        bad(`${name} per person must be 1 to 100, and no more than the supply.`);
      }
      if (!ph.names.length || ph.names.some((h) => !LIST_ENTRY.test(h))) bad(`${name} needs a list of .ai names or wallet addresses.`);
      if (c.allowlist.length + phases.reduce((n, x) => n + x.names.length, 0) > MAX_NAMES) bad(`At most ${MAX_NAMES} names in total across the allowlist and phases.`);
      if (ph.kind === "gtd" && ph.names.length * ph.perPerson > c.maxSupply - reserve) {
        bad("Every GTD name must be guaranteed: names x per person can't be more than the supply left after the reserve.");
      }
    });
  }
  return errs;
}

function toBase64Url(s: string): string {
  let bin = "";
  for (const b of new TextEncoder().encode(s)) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** The `config` parameter of /api/plan/create-drop. */
export function encodeConfig(c: DropForm): string {
  return toBase64Url(JSON.stringify(c));
}

export function decodeConfig(s: string): DropForm {
  const b64 = s.replace(/-/g, "+").replace(/_/g, "/");
  const bin = atob(b64 + "=".repeat((4 - (b64.length % 4)) % 4));
  return JSON.parse(new TextDecoder().decode(Uint8Array.from(bin, (ch) => ch.charCodeAt(0))));
}
