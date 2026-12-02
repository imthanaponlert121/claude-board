import { describe, expect, it } from "vitest";
import { createApp } from "../server/app.js";
import { openDb } from "../server/db.js";

const post = (body: unknown) => ({ method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

describe("S9 templates", () => {
  it("S9 lists Easy/Medium/Hard tiers", async () => {
    const app = createApp(openDb(":memory:"));
    const t = await (await app.request("/api/templates")).json();
    expect(t.map((x: { id: string }) => x.id)).toEqual(["easy", "medium", "hard"]);
  });

  it("S9 new card has template values", async () => {
    const app = createApp(openDb(":memory:"));
    const card = await (await app.request("/api/cards", post({ title: "A", template: "hard" }))).json();
    expect(card).toMatchObject({ max_turns: 80, max_budget_usd: 5, permission_mode: "acceptEdits" });
  });

  it("S9 rejects an unknown template", async () => {
    const app = createApp(openDb(":memory:"));
    expect((await app.request("/api/cards", post({ title: "A", template: "nope" }))).status).toBe(400);
  });
});
