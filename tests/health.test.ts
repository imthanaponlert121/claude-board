import { describe, expect, it } from "vitest";
import { createApp } from "../server/app.js";

describe("health", () => {
  it("returns ok", async () => {
    const res = await createApp().request("/api/health");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
  });
});
