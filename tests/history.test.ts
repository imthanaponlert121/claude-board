import { describe, expect, it } from "vitest";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { createApp } from "../server/app.js";
import { openDb } from "../server/db.js";
import { Runner } from "../server/runner.js";

const FAKE = join(__dirname, "fake-claude.mjs");
const post = (body?: unknown) => ({ method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body ?? {}) });
async function until(fn: () => boolean) { for (let i = 0; i < 100 && !fn(); i++) await sleep(50); }

function setup() {
  const db = openDb(":memory:");
  const sent: string[][] = [];
  const app = createApp(db, new Runner(db, FAKE, (t, m) => sent.push([t, m])));
  return { db, app, sent };
}

describe("S11 notifications and run history", () => {
  it("S11 notifies on Wait-For-Approve", async () => {
    const { db, app, sent } = setup();
    const c = await (await app.request("/api/cards", post({ title: "Report", prompt: "go" }))).json();
    await app.request(`/api/cards/${c.id}/run`, post());
    await until(() => (db.prepare('SELECT "column" c FROM cards').get() as any).c === "Reviewing");
    expect(sent).toEqual([]); // a finished plan does not notify
    await app.request(`/api/cards/${c.id}/approve`, post());
    await until(() => sent.length > 0);
    expect(sent).toEqual([["Ready for approval", "Report (done)"]]);
    expect(db.prepare('SELECT "column" c FROM cards').get()).toEqual({ c: "Wait-For-Approve" });
  });

  it("S11 notifies on Failed but not on user Stop or a finished plan", async () => {
    const { app, sent } = setup();
    process.env.FAKE_MODE = "fail";
    try {
      const c = await (await app.request("/api/cards", post({ title: "Bad", prompt: "go" }))).json();
      await app.request(`/api/cards/${c.id}/run`, post());
      await until(() => sent.length > 0);
      expect(sent).toEqual([["Run failed", "Bad (failed)"]]);
    } finally { delete process.env.FAKE_MODE; }
    process.env.FAKE_MODE = "hang";
    try {
      const c = await (await app.request("/api/cards", post({ title: "Hang", prompt: "go" }))).json();
      await app.request(`/api/cards/${c.id}/run`, post());
      await app.request(`/api/cards/${c.id}/stop`, post());
      await sleep(300);
      expect(sent).toHaveLength(1);
    } finally { delete process.env.FAKE_MODE; }
  });

  it("S11 history lists runs and returns the full transcript", async () => {
    const { app } = setup();
    const c = await (await app.request("/api/cards", post({ title: "H", prompt: "go" }))).json();
    const { run } = await (await app.request(`/api/cards/${c.id}/run`, post())).json();
    await sleep(500);
    const list = await (await app.request(`/api/cards/${c.id}/runs`)).json();
    expect(list[0]).toMatchObject({ id: run, kind: "plan", status: "done", input_tokens: 1500, output_tokens: 500, cache_tokens: 150, tokens: 2000, turns: 2 });
    const full = await (await app.request(`/api/runs/${run}`)).json();
    expect(full.log.length).toBeGreaterThan(0);
    expect((await app.request("/api/runs/999")).status).toBe(404);
  });
});
