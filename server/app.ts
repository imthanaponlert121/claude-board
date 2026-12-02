import { Hono } from "hono";
import type { Db } from "./db.js";
import { Runner } from "./runner.js";
import { streamSSE } from "hono/streaming";
import { readdirSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, resolve } from "node:path";
import { SETTING_KEYS, validateSettings } from "./settings.js";

export const COLUMNS = [
  "Todolist", "Send-To-Claude", "Planning", "Reviewing", "Working",
  "Checking", "Failed", "Wait-For-Approve", "Done",
] as const;

// Columns only the server-side runner may enter (never via the manual move API).
const AUTOMATED = new Set(["Planning", "Working", "Checking"]);

function isDir(p: string) { try { return statSync(p).isDirectory(); } catch { return false; } }

export function createApp(db?: Db, runner = db ? new Runner(db, process.env.CLAUDE_BIN) : undefined) {
  const app = new Hono();
  app.get("/api/health", (c) => c.json({ ok: true }));
  if (!db) return app;

  // Folder picker: lists sub-directories only (no files), hidden ones skipped. Starts at the home dir.
  app.get("/api/fs/dirs", (c) => {
    const path = resolve(c.req.query("path") || homedir());
    try {
      if (!statSync(path).isDirectory()) return c.json({ error: "not a directory" }, 400);
      const dirs = readdirSync(path, { withFileTypes: true })
        .filter((d) => !d.name.startsWith(".") && (d.isDirectory() || (d.isSymbolicLink() && isDir(resolve(path, d.name)))))
        .map((d) => d.name).sort((a, b) => a.localeCompare(b));
      return c.json({ path, parent: dirname(path) === path ? null : dirname(path), dirs });
    } catch { return c.json({ error: "cannot read directory" }, 400); }
  });

  app.get("/api/columns", (c) => c.json(COLUMNS));

  const SEL = `SELECT id, title, prompt, "column", position, plan_text, run_cap, runs_used, ${SETTING_KEYS.join(", ")} FROM cards`;

  app.get("/api/cards", (c) => c.json(db.prepare(`${SEL} ORDER BY position, id`).all()));

  app.post("/api/cards", async (c) => {
    const body = await c.req.json().catch(() => ({}));
    const title = typeof body.title === "string" ? body.title.trim() : "";
    if (!title) return c.json({ error: "title required" }, 400);
    const prompt = typeof body.prompt === "string" ? body.prompt : "";
    const info = db.prepare("INSERT INTO cards (title, prompt, run_cap) VALUES (?, ?, 2)").run(title, prompt);
    const card = db.prepare(`${SEL} WHERE id = ?`).get(info.lastInsertRowid);
    return c.json(card, 201);
  });

  app.patch("/api/cards/:id", async (c) => {
    const body = await c.req.json().catch(() => ({}));
    const sets: string[] = [];
    const vals: Record<string, string> = { id: c.req.param("id") };
    if (body.title !== undefined) {
      if (typeof body.title !== "string" || !body.title.trim()) return c.json({ error: "title required" }, 400);
      sets.push("title = @title"); vals.title = body.title.trim();
    }
    if (body.prompt !== undefined) {
      if (typeof body.prompt !== "string") return c.json({ error: "prompt must be a string" }, 400);
      sets.push("prompt = @prompt"); vals.prompt = body.prompt;
    }
    if (sets.length) db.prepare(`UPDATE cards SET ${sets.join(", ")} WHERE id = @id`).run(vals);
    const card = db.prepare(`${SEL} WHERE id = ?`).get(c.req.param("id"));
    return card ? c.json(card) : c.json({ error: "not found" }, 404);
  });

  app.patch("/api/cards/:id/settings", async (c) => {
    const body = await c.req.json().catch(() => ({}));
    const r = validateSettings(body);
    if ("error" in r) return c.json({ error: r.error }, 400);
    const keys = Object.keys(r.patch);
    if (keys.length) {
      const info = db.prepare(`UPDATE cards SET ${keys.map((k) => `${k} = @${k}`).join(", ")} WHERE id = @id`)
        .run({ ...r.patch, id: c.req.param("id") });
      if (info.changes === 0) return c.json({ error: "not found" }, 404);
    }
    const card = db.prepare(`${SEL} WHERE id = ?`).get(c.req.param("id"));
    return card ? c.json(card) : c.json({ error: "not found" }, 404);
  });

  app.post("/api/cards/:id/move", async (c) => {
    const body = await c.req.json().catch(() => ({}));
    const column = body.column;
    if (!COLUMNS.includes(column) || AUTOMATED.has(column)) return c.json({ error: "invalid column" }, 400);
    const info = db.prepare('UPDATE cards SET "column" = ? WHERE id = ?').run(column, c.req.param("id"));
    if (info.changes === 0) return c.json({ error: "not found" }, 404);
    return c.json({ ok: true });
  });

  app.post("/api/cards/:id/run", (c) => {
    const r = runner!.start(Number(c.req.param("id")));
    return "error" in r ? c.json({ error: r.error }, r.status) : c.json({ run: r.run }, 201);
  });

  // Reviewing -> Working: optional edited plan is saved and used in the Working run.
  app.post("/api/cards/:id/approve", async (c) => {
    const id = Number(c.req.param("id"));
    const body = await c.req.json().catch(() => ({}));
    const card = db.prepare('SELECT "column" col FROM cards WHERE id = ?').get(id) as { col: string } | undefined;
    if (!card) return c.json({ error: "not found" }, 404);
    if (card.col !== "Reviewing") return c.json({ error: "card is not in Reviewing" }, 409);
    if (body.plan_text !== undefined && typeof body.plan_text !== "string") return c.json({ error: "plan_text must be a string" }, 400);
    if (typeof body.plan_text === "string") db.prepare("UPDATE cards SET plan_text = ? WHERE id = ?").run(body.plan_text, id);
    const r = runner!.start(id);
    return "error" in r ? c.json({ error: r.error }, r.status) : c.json({ run: r.run }, 201);
  });

  // Wait-For-Approve decisions. Request-changes starts another (counted) Working run.
  const inReview = (id: number) => (db.prepare('SELECT "column" col FROM cards WHERE id = ?').get(id) as { col: string } | undefined);
  const decide = (to: string) => (c: any) => {
    const id = Number(c.req.param("id")); const card = inReview(id);
    if (!card) return c.json({ error: "not found" }, 404);
    if (card.col !== "Wait-For-Approve") return c.json({ error: "card is not in Wait-For-Approve" }, 409);
    db.prepare('UPDATE cards SET "column" = ? WHERE id = ?').run(to, id);
    return c.json({ ok: true });
  };
  app.post("/api/cards/:id/approve-result", decide("Done"));
  app.post("/api/cards/:id/reject", decide("Todolist"));
  app.post("/api/cards/:id/request-changes", async (c) => {
    const id = Number(c.req.param("id")); const card = inReview(id);
    const body = await c.req.json().catch(() => ({}));
    if (!card) return c.json({ error: "not found" }, 404);
    if (card.col !== "Wait-For-Approve") return c.json({ error: "card is not in Wait-For-Approve" }, 409);
    if (typeof body.note !== "string" || !body.note.trim()) return c.json({ error: "note required" }, 400);
    const r = runner!.start(id, body.note);
    return "error" in r ? c.json({ error: r.error }, r.status) : c.json({ run: r.run }, 201);
  });

  // User allows one more Working run (max 2 per card).
  app.post("/api/cards/:id/grant", (c) => {
    const info = db.prepare("UPDATE cards SET run_cap = run_cap + 1 WHERE id = ? AND run_cap < 2").run(c.req.param("id"));
    if (info.changes === 0) return c.json({ error: db.prepare("SELECT 1 FROM cards WHERE id = ?").get(c.req.param("id")) ? "max 2 runs per card" : "not found" }, db.prepare("SELECT 1 FROM cards WHERE id = ?").get(c.req.param("id")) ? 409 : 404);
    return c.json(db.prepare(`${SEL} WHERE id = ?`).get(c.req.param("id")));
  });

  app.post("/api/cards/:id/stop", (c) =>
    runner!.stop(Number(c.req.param("id"))) ? c.json({ ok: true }) : c.json({ error: "not running" }, 409));

  app.get("/api/cards/:id/runs", (c) =>
    c.json(db.prepare("SELECT id, status, exit_code, cost_usd, started_at, ended_at FROM runs WHERE card_id = ? ORDER BY id DESC").all(c.req.param("id"))));

  app.get("/api/runs/:id/stream", (c) => {
    const id = Number(c.req.param("id"));
    if (!db.prepare("SELECT 1 FROM runs WHERE id = ?").get(id)) return c.json({ error: "not found" }, 404);
    return streamSSE(c, async (stream) => {
      let finish!: () => void;
      const ended = new Promise<void>((r) => (finish = r));
      const off = runner!.subscribe(id, (e) => {
        void stream.writeSSE({ event: e.type, data: JSON.stringify(e) }).then(() => { if (e.type === "end") finish(); });
      })!;
      stream.onAbort(() => { off(); finish(); });
      await ended;
      off();
    });
  });

  return app;
}
