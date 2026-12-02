import { describe, expect, it } from "vitest";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { readFileSync } from "node:fs";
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

describe("S4/S5 plan, review, work flow", () => {
  const post = (app: any, path: string, body?: unknown) => app.request(path, req("POST", body));
  const settle = async (db: any) => until(() => (db.prepare("SELECT count(*) n FROM runs WHERE status='running'").get() as any).n === 0);
  const col = (db: any, id: number) => (db.prepare('SELECT "column" c FROM cards WHERE id=?').get(id) as any).c;

  it("S4 plan run goes Planning -> Reviewing with plan text, uncounted; approved plan feeds Working run", async () => {
    const { db, app, mk } = setup();
    const id = await mk();
    await post(app, `/api/cards/${id}/move`, { column: "Send-To-Claude" });
    const pfile = join(tmpdir(), `argv-plan-${Date.now()}.json`);
    process.env.FAKE_ARGV_FILE = pfile;
    const r = await post(app, `/api/cards/${id}/run`);
    expect(r.status).toBe(201);
    expect(col(db, id)).toBe("Planning");
    await settle(db);
    delete process.env.FAKE_ARGV_FILE;
    const pargv = JSON.parse(readFileSync(pfile, "utf8")).argv as string[];
    expect(pargv[1]).toContain("review the task");
    expect(pargv[1]).toContain("Do not ask the user any question");
    expect(pargv[1]).toContain("plain text only");
    expect(pargv[pargv.indexOf("--permission-mode") + 1]).toBe("plan");
    expect(pargv[pargv.indexOf("--disallowedTools") + 1]).toContain("AskUserQuestion");
    await settle(db);
    expect(db.prepare("SELECT column c, plan_text p, runs_used u FROM cards WHERE id=?".replace("column", '"column"')).get(id)).toEqual({ c: "Reviewing", p: "PLAN: step 1", u: 0 });
    expect(db.prepare("SELECT kind FROM runs").get()).toEqual({ kind: "plan" });

    const file = join(tmpdir(), `argv-${Date.now()}.json`);
    process.env.FAKE_ARGV_FILE = file;
    try {
      expect((await post(app, `/api/cards/${id}/approve`, { plan_text: "EDITED PLAN" })).status).toBe(201);
      await settle(db);
    } finally { delete process.env.FAKE_ARGV_FILE; }
    expect(JSON.parse(readFileSync(file, "utf8")).argv[1]).toContain("Approved plan:\nEDITED PLAN");
    expect(col(db, id)).toBe("Wait-For-Approve");
    expect((await post(app, `/api/cards/${id}/approve`)).status).toBe(409); // no longer in Reviewing
  });

  it("S5 per-card run cap (2) blocks a third Working run", async () => {
    const { db, app, mk } = setup();
    const id = await mk();
    for (let i = 0; i < 2; i++) { expect((await post(app, `/api/cards/${id}/run`)).status).toBe(201); await settle(db); }
    expect((await post(app, `/api/cards/${id}/run`)).status).toBe(429);
    expect((await post(app, `/api/cards/${id}/grant`)).status).toBe(409);
    expect((await post(app, "/api/cards/99/grant")).status).toBe(404);
  });

  it("S7 approve-result, reject and request-changes at Wait-For-Approve", async () => {
    const { db, app, mk } = setup();
    const id = await mk();
    expect((await post(app, `/api/cards/${id}/approve-result`)).status).toBe(409); // not there yet
    await post(app, `/api/cards/${id}/run`); await settle(db);
    expect(col(db, id)).toBe("Wait-For-Approve");
    expect((await post(app, `/api/cards/${id}/request-changes`, {})).status).toBe(400);
    const file = join(tmpdir(), `argv-rc-${Date.now()}.json`);
    process.env.FAKE_ARGV_FILE = file;
    try {
      expect((await post(app, `/api/cards/${id}/request-changes`, { note: "make it blue" })).status).toBe(201);
      await settle(db);
    } finally { delete process.env.FAKE_ARGV_FILE; }
    expect(JSON.parse(readFileSync(file, "utf8")).argv[1]).toContain("Changes requested after review:\nmake it blue");
    expect((await post(app, `/api/cards/${id}/request-changes`, { note: "again" })).status).toBe(429); // 2 runs used
    expect((await post(app, `/api/cards/${id}/approve-result`)).status).toBe(200);
    expect(col(db, id)).toBe("Done");
    const other = await mk(); await post(app, `/api/cards/${other}/run`); await settle(db);
    expect((await post(app, `/api/cards/${other}/reject`)).status).toBe(200);
    expect(col(db, other)).toBe("Todolist");
  });
});
