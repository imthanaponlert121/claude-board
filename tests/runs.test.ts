import { describe, expect, it } from "vitest";
import { join } from "node:path";
import { createApp } from "../server/app.js";
import { openDb } from "../server/db.js";
import { Runner } from "../server/runner.js";

const FAKE = join(__dirname, "fake-claude.mjs");
const req = (method: string, body?: unknown) => ({ method, headers: { "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function setup() {
  const db = openDb(":memory:");
  const app = createApp(db, new Runner(db, FAKE));
  const mk = async (prompt = "do it") => (await (await app.request("/api/cards", req("POST", { title: "A", prompt }))).json()).id as number;
  return { db, app, mk };
}
async function until(fn: () => boolean) { for (let i = 0; i < 100 && !fn(); i++) await sleep(50); }

describe("S4 run, stop, live log", () => {
  it("S4 run moves card to Working then Wait-For-Approve and records cost", async () => {
    const { db, app, mk } = setup();
    const id = await mk();
    const r = await app.request(`/api/cards/${id}/run`, req("POST"));
    expect(r.status).toBe(201);
    expect((db.prepare('SELECT "column" c FROM cards WHERE id=?').get(id) as any).c).toBe("Working");
    await until(() => (db.prepare("SELECT status s FROM runs").get() as any).s !== "running");
    expect(db.prepare('SELECT "column" c FROM cards WHERE id=?').get(id)).toEqual({ c: "Wait-For-Approve" });
    expect(db.prepare("SELECT status, cost_usd FROM runs").get()).toEqual({ status: "done", cost_usd: 0.01 });
  });

  it("S4 failed exit goes to Failed; empty prompt rejected", async () => {
    const { db, app, mk } = setup();
    expect((await app.request(`/api/cards/${await mk("  ")}/run`, req("POST"))).status).toBe(400);
    expect((await app.request("/api/cards/99/run", req("POST"))).status).toBe(404);
    process.env.FAKE_MODE = "fail";
    try {
      const id = await mk();
      await app.request(`/api/cards/${id}/run`, req("POST"));
      await until(() => (db.prepare("SELECT status s FROM runs").get() as any).s !== "running");
    } finally { delete process.env.FAKE_MODE; }
    expect(db.prepare("SELECT status FROM runs").get()).toEqual({ status: "failed" });
  });

  it("S4 Stop kills the process; caps enforced server-side", async () => {
    const { db, app, mk } = setup();
    process.env.FAKE_MODE = "hang";
    try {
      const [a, b, c] = [await mk(), await mk(), await mk()];
      expect((await app.request(`/api/cards/${a}/run`, req("POST"))).status).toBe(201);
      expect((await app.request(`/api/cards/${a}/run`, req("POST"))).status).toBe(409); // per-card
      expect((await app.request(`/api/cards/${b}/run`, req("POST"))).status).toBe(201);
      expect((await app.request(`/api/cards/${c}/run`, req("POST"))).status).toBe(429); // global max 2
      expect((await app.request(`/api/cards/${a}/stop`, req("POST"))).status).toBe(200);
      await until(() => (db.prepare("SELECT status s FROM runs WHERE card_id=?").get(a) as any).s !== "running");
      expect(db.prepare("SELECT status FROM runs WHERE card_id=?").get(a)).toEqual({ status: "stopped" });
      expect((await app.request(`/api/cards/${a}/stop`, req("POST"))).status).toBe(409);
      await app.request(`/api/cards/${b}/stop`, req("POST"));
      await until(() => (db.prepare("SELECT count(*) n FROM runs WHERE status='running'").get() as any).n === 0);
    } finally { delete process.env.FAKE_MODE; }
  });

  it("S4 SSE streams log lines then end", async () => {
    const { app, mk } = setup();
    process.env.FAKE_MODE = "stream";
    let text: string;
    try {
      const id = await mk();
      const { run } = await (await app.request(`/api/cards/${id}/run`, req("POST"))).json();
      text = await (await app.request(`/api/runs/${run}/stream`)).text();
    } finally { delete process.env.FAKE_MODE; }
    expect(text).toContain("event: log");
    expect(text).toContain('\\"n\\":3');
    expect(text).toContain("event: end");
    expect(text).toContain("done");
    expect((await app.request("/api/runs/999/stream")).status).toBe(404);
  });
});
