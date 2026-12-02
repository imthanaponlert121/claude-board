import { Hono } from "hono";
import type { Db } from "./db.js";
import { SETTING_KEYS, validateSettings } from "./settings.js";

export const COLUMNS = [
  "Todolist", "Send-To-Claude", "Planning", "Reviewing", "Working",
  "Checking", "Failed", "Wait-For-Approve", "Done",
] as const;

// Columns only the server-side runner may enter (never via the manual move API).
const AUTOMATED = new Set(["Planning", "Working", "Checking"]);

export function createApp(db?: Db) {
  const app = new Hono();
  app.get("/api/health", (c) => c.json({ ok: true }));
  if (!db) return app;

  app.get("/api/columns", (c) => c.json(COLUMNS));

  const SEL = `SELECT id, title, prompt, "column", position, ${SETTING_KEYS.join(", ")} FROM cards`;

  app.get("/api/cards", (c) => c.json(db.prepare(`${SEL} ORDER BY position, id`).all()));

  app.post("/api/cards", async (c) => {
    const body = await c.req.json().catch(() => ({}));
    const title = typeof body.title === "string" ? body.title.trim() : "";
    if (!title) return c.json({ error: "title required" }, 400);
    const prompt = typeof body.prompt === "string" ? body.prompt : "";
    const info = db.prepare("INSERT INTO cards (title, prompt) VALUES (?, ?)").run(title, prompt);
    const card = db.prepare(`${SEL} WHERE id = ?`).get(info.lastInsertRowid);
    return c.json(card, 201);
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

  return app;
}
