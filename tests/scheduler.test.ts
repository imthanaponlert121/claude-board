import { describe, expect, it } from "vitest";
import { join } from "node:path";
import { createApp } from "../server/app.js";
import { openDb } from "../server/db.js";
import { Runner } from "../server/runner.js";
import { tick } from "../server/scheduler.js";

const FAKE = join(__dirname, "fake-claude.mjs");
const json = (method: string, body: unknown) => ({ method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
const at = (h: number, m: number, day = 5) => new Date(2026, 0, day, h, m);

async function setup(auto: boolean, n = 1) {
  const db = openDb(":memory:");
  const runner = new Runner(db, FAKE);
  const app = createApp(db, runner);
  const ids: number[] = [];
  for (let i = 0; i < n; i++) {
    const c = await (await app.request("/api/cards", json("POST", { title: `T${i}`, prompt: "go", template: "easy" }))).json();
    await app.request(`/api/cards/${c.id}/schedule`, json("PATCH", { schedule_time: "09:00", schedule_date: "2026-01-05", auto_run: auto }));
    ids.push(c.id);
  }
  return { db, runner, app, ids };
}

describe("S10 scheduled cards", () => {
  it("S10 validates the schedule", async () => {
    const { app, ids } = await setup(false);
    expect((await app.request(`/api/cards/${ids[0]}/schedule`, json("PATCH", { schedule_time: "25:00" }))).status).toBe(400);
    expect((await app.request("/api/cards/999/schedule", json("PATCH", { schedule_time: "08:00" }))).status).toBe(404);
  });

  it("S10 clone appears at the time, once a day, with settings, in Todolist when auto-run is off", async () => {
    const { db, runner } = await setup(false);
    expect(tick(db, runner, at(8, 59))).toEqual([]);
    const made = tick(db, runner, at(9, 0));
    expect(made).toHaveLength(1);
    expect(db.prepare('SELECT title, "column", max_turns, schedule_time FROM cards WHERE id = ?').get(made[0]))
      .toEqual({ title: "T0", column: "Todolist", max_turns: 10, schedule_time: "" });
    expect(tick(db, runner, at(9, 30))).toEqual([]);
    expect(tick(db, runner, at(9, 0, 6))).toHaveLength(1); // next day
  });

  it("S10 repeats every N days from the chosen start date", async () => {
    const { db, runner, app, ids } = await setup(false);
    await app.request(`/api/cards/${ids[0]}/schedule`, json("PATCH", { schedule_every_days: 2 }));
    expect(tick(db, runner, at(9, 0, 5))).toHaveLength(1);
    expect(tick(db, runner, at(9, 0, 6))).toEqual([]);
    expect(tick(db, runner, at(9, 0, 7))).toHaveLength(1);
    expect(db.prepare("SELECT schedule_date d FROM cards WHERE id = ?").get(ids[0])).toEqual({ d: "2026-01-09" });
  });

  it("S10 waits for a future start date and validates interval and date", async () => {
    const { db, runner, app, ids } = await setup(false);
    const patch = (b: unknown) => app.request(`/api/cards/${ids[0]}/schedule`, json("PATCH", b));
    expect((await patch({ schedule_date: "2026-01-10" })).status).toBe(200);
    expect(tick(db, runner, at(9, 0, 5))).toEqual([]);
    expect(tick(db, runner, at(9, 0, 10))).toHaveLength(1);
    for (const bad of [{ schedule_every_days: 0 }, { schedule_every_days: 1.5 }, { schedule_every_days: 400 }, { schedule_date: "2026-02-31" }, { schedule_date: "tomorrow" }])
      expect((await patch(bad)).status).toBe(400);
  });

  it("S10 defaults the start date when only a time is set", async () => {
    const db = openDb(":memory:");
    const app = createApp(db, new Runner(db, FAKE));
    const c = await (await app.request("/api/cards", json("POST", { title: "A", prompt: "x" }))).json();
    const r = await (await app.request(`/api/cards/${c.id}/schedule`, json("PATCH", { schedule_time: "23:59" }))).json();
    expect(r.schedule_date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(r.schedule_every_days).toBe(1);
  });

  it("S10 auto-run starts a plan run only when enabled, within the daily cap", async () => {
    const { db, runner } = await setup(true, 3);
    const made = tick(db, runner, at(9, 0), 2);
    expect(made).toHaveLength(3);
    const cols = made.map((id) => (db.prepare('SELECT "column" c FROM cards WHERE id = ?').get(id) as any).c);
    expect(cols.filter((c) => c !== "Todolist")).toHaveLength(2);
    expect(cols.filter((c) => c === "Todolist")).toHaveLength(1);
    expect(db.prepare("SELECT count(*) n FROM runs").get()).toEqual({ n: 2 });
    runner.stop; // fake exits on its own
  });
});
