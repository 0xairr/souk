import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { VERIFIED, verifiedCover } from "@/lib/config";

describe("top collection covers", () => {
  it("every top collection has a cover that Souk serves itself", () => {
    for (const v of VERIFIED) {
      expect(v.cover, v.name).toMatch(/^\/covers\/0x[0-9a-f]{40}\.(png|jpg|webp)$/);
      expect(existsSync(fileURLToPath(new URL(`../public${v.cover}`, import.meta.url))), `${v.name}: ${v.cover}`).toBe(true);
    }
  });

  it("finds a cover by address in any case, and none for other collections", () => {
    expect(verifiedCover("0xE3B1D32E43CE8D658368E2CBFF95D57EF39BE8A6")).toBe("/covers/0xe3b1d32e43ce8d658368e2cbff95d57ef39be8a6.webp");
    expect(verifiedCover("0x0000000000000000000000000000000000000001")).toBeNull();
  });
});
