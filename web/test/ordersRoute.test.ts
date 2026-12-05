import { describe, expect, it, vi } from "vitest";

// The internals fail in a way that would leak if passed through: an error naming a private RPC URL.
vi.mock("@/lib/readApi", () => ({
  submitOrder: vi.fn(async () => {
    throw new Error("rpc down at https://private-rpc.example/key123");
  }),
  openOrders: vi.fn(async () => []),
}));

import { GET, POST } from "@/app/api/orders/route";
import { openOrders } from "@/lib/readApi";

describe("/api/orders always answers in JSON an agent can read", () => {
  // From the audit: POST awaited submitOrder bare, so any chain or index failure escaped as a
  // framework 500 page instead of the {error} JSON every other path returns.
  it("turns an internal failure on POST into a fixed 503, leaking nothing", async () => {
    const res = await POST(
      new Request("http://x/api/orders", {
        method: "POST",
        body: JSON.stringify({ order: {}, signature: "0x" }),
        headers: { "x-forwarded-for": "203.0.113.7" },
      }),
    );
    expect(res.status).toBe(503);
    const body = await res.json();
    expect(body.error).toMatch(/could not be saved/i);
    expect(JSON.stringify(body)).not.toContain("private-rpc");
  });

  it("reads an empty ?collection= as no filter", async () => {
    await GET(new Request("http://x/api/orders?collection="));
    expect(openOrders).toHaveBeenLastCalledWith(undefined);
  });
});
