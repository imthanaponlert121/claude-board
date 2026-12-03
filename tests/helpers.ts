import { join } from "node:path";
import { createApp } from "../server/app.js";
import { openDb, type Db } from "../server/db.js";
import { Runner } from "../server/runner.js";

export const FAKE = join(__dirname, "fake-claude.mjs");
export const req = (method: string, body?: unknown) => ({ method, headers: { "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
export async function until(fn: () => boolean) { for (let i = 0; i < 100 && !fn(); i++) await sleep(50); }

export function setup(opts: Parameters<typeof createApp>[2] = {}) {
  const db = openDb(":memory:");
  const runner = new Runner(db, FAKE);
  const app = createApp(db, runner, opts);
  const mk = async (prompt = "do it") => (await (await app.request("/api/cards", req("POST", { title: "A", prompt }))).json()).id as number;
  return { db, app, runner, mk };
}

export const post = (app: ReturnType<typeof createApp>, path: string, body?: unknown) => app.request(path, req("POST", body));
export const settle = (db: Db) => until(() => (db.prepare("SELECT count(*) n FROM runs WHERE status='running'").get() as any).n === 0);
export const col = (db: Db, id: number) => (db.prepare('SELECT "column" c FROM cards WHERE id=?').get(id) as any).c as string;

/** Plan run to Reviewing (gate 1), approve, work run to Wait-For-Approve (gate 2). */
export async function fullRun(app: ReturnType<typeof createApp>, db: Db, id: number) {
  await post(app, `/api/cards/${id}/run`); await settle(db);
  await post(app, `/api/cards/${id}/approve`); await settle(db);
}
