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
};

export type FieldError = { field: keyof DropForm; message: string };

const bytes = (s: string) => new TextEncoder().encode(s).length;
const clean = (s: string) => !/[\x00-\x1f"\\\x7f]/.test(s);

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
    bytes(img) <= 16_384 &&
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
  if (!/^\d{1,12}(\.\d{1,18})?$/.test(c.price)) errs.push({ field: "price", message: "Use an amount in BNB, like 0.01, or 0 for free." });
  if (c.allowlist.length > 1000 || c.allowlist.some((h) => !/^[a-z0-9]{1,64}$/.test(h))) {
    errs.push({ field: "allowlist", message: "Use up to 1000 .ai names, lowercase letters and digits only." });
  }
  if (c.end !== undefined && c.end <= (c.start ?? now)) errs.push({ field: "end", message: "The end must be after the start." });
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
