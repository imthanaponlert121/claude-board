import { Hono } from "hono";
import type { Db } from "./db.js";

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

  app.get("/api/cards", (c) =>
    c.json(db.prepare('SELECT id, title, prompt, "column", position FROM cards ORDER BY position, id').all()));

  app.post("/api/cards", async (c) => {
    const body = await c.req.json().catch(() => ({}));
    const title = typeof body.title === "string" ? body.title.trim() : "";
    if (!title) return c.json({ error: "title required" }, 400);
    const prompt = typeof body.prompt === "string" ? body.prompt : "";
    const info = db.prepare("INSERT INTO cards (title, prompt) VALUES (?, ?)").run(title, prompt);
    const card = db.prepare('SELECT id, title, prompt, "column", position FROM cards WHERE id = ?').get(info.lastInsertRowid);
    return c.json(card, 201);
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
