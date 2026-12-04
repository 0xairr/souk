import { describe, expect, it } from "vitest";
import { createMemo } from "@/lib/memo";

const tick = () => new Promise((r) => setTimeout(r, 0));

describe("memo", () => {
  it("serves the cached value within the TTL", async () => {
    const { memo } = createMemo(1000, 10);
    let n = 0;
    expect(await memo("k", async () => ++n, 0)).toBe(1);
    expect(await memo("k", async () => ++n, 500)).toBe(1);
  });

  it("after the TTL, serves the old value at once and refreshes in the background", async () => {
    const { memo } = createMemo(1000, 10);
    let n = 0;
    await memo("k", async () => ++n, 0);
    expect(await memo("k", async () => ++n, 2000)).toBe(1); // stale, no wait
    await tick();
    expect(await memo("k", async () => ++n, Date.now())).toBe(2); // refreshed
  });

  it("keeps the last good value if a refresh fails", async () => {
    const { memo } = createMemo(1000, 10);
    await memo("k", async () => 1, 0);
    expect(await memo("k", async () => Promise.reject(new Error("rpc down")), 2000)).toBe(1);
    await tick();
    expect(await memo("k", async () => 3, 2000)).toBe(1); // still the good one; a retry starts
  });

  it("forgets a first computation that failed", async () => {
    const { memo, size } = createMemo(1000, 10);
    await expect(memo("k", async () => Promise.reject(new Error("x")), 0)).rejects.toThrow();
    await tick();
    expect(size()).toBe(0);
  });

  it("caps the number of entries", async () => {
    const { memo, size } = createMemo(1000, 2);
    for (const k of ["a", "b", "c"]) await memo(k, async () => k, 0);
    expect(size()).toBe(2);
  });
});
