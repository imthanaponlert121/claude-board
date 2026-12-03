import { Hono } from "hono";
import type { Db } from "./db.js";
import { Runner } from "./runner.js";
import { streamSSE } from "hono/streaming";
import { readdirSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, resolve } from "node:path";
import { SETTING_KEYS, validateSettings } from "./settings.js";
import { getAppSettings, saveAppSettings, validateAppSettings } from "./appSettings.js";
import { TEMPLATES } from "./templates.js";
import { addDays, localDate, localTime } from "./scheduler.js";
import { calendarEvents, dashboard, listConnectors, scheduleIcs, type Connector } from "./insights.js";

export const COLUMNS = [
  "Todolist", "Send-To-Claude", "Planning", "Reviewing", "Working",
  "Checking", "Failed", "Wait-For-Approve", "Done",
] as const;

// Columns only the server-side runner may enter (never via the manual move API).
const AUTOMATED = new Set(["Planning", "Working", "Checking"]);

function isDir(p: string) { try { return statSync(p).isDirectory(); } catch { return false; } }

export type AppOpts = { connectors?: () => Promise<Connector[]> };

export function createApp(db?: Db, runner = db ? new Runner(db, process.env.CLAUDE_BIN) : undefined, opts: AppOpts = {}) {
  const app = new Hono();
  app.get("/api/health", (c) => c.json({ ok: true }));
  if (!db) return app;
  const listConns = opts.connectors ?? (() => listConnectors());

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
  app.get("/api/templates", (c) => c.json(TEMPLATES));

  app.get("/api/settings", (c) => c.json(getAppSettings(db)));
  app.patch("/api/settings", async (c) => {
    const r = validateAppSettings(await c.req.json().catch(() => ({})));
    if ("error" in r) return c.json({ error: r.error }, 400);
    saveAppSettings(db, r.patch);
    return c.json(getAppSettings(db));
  });

  app.get("/api/dashboard", (c) => c.json(dashboard(db)));
  app.get("/api/calendar", (c) => {
    const from = c.req.query("from") ?? "", to = c.req.query("to") ?? "";
    if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to)) return c.json({ error: "from and to (YYYY-MM-DD) required" }, 400);
    return c.json(calendarEvents(db, from, to));
  });
  app.get("/api/calendar.ics", (c) => c.body(scheduleIcs(db), 200, { "content-type": "text/calendar; charset=utf-8" }));
  app.get("/api/connectors", async (c) => {
    try { return c.json(await listConns()); } catch { return c.json({ error: "could not run `claude mcp list`" }, 502); }
  });

  // Latest run of the card, for the live progress line on the board.
  const latest = (col: string) => `(SELECT ${col} FROM runs WHERE card_id = cards.id ORDER BY id DESC LIMIT 1)`;
  const SEL = `SELECT id, title, prompt, "column", position, plan_text, run_cap, runs_used, schedule_time, schedule_every_days, schedule_date, auto_run, cloned_from,
    connectors, session_id, needs_input, needs_input_text, auto_run_at, ${SETTING_KEYS.join(", ")},
    ${latest("id")} AS run_id, ${latest("kind")} AS run_kind, ${latest("status")} AS run_status, ${latest("started_at")} AS run_started_at,
    ${latest("turns")} AS run_turns, ${latest("input_tokens + output_tokens")} AS run_tokens, ${latest("last_activity")} AS run_activity FROM cards`;

  // Cards go out with connector names, a 0/1 needs_input flag as boolean and the token limit derived from the USD hard cap.
  const shape = (r: any) => {
    if (!r) return r;
    let names: string[] = [];
    try { names = (JSON.parse(r.connectors) as Connector[]).map((x) => x.name); } catch { /* none */ }
    return { ...r, connectors: names, needs_input: !!r.needs_input, token_limit: Math.round(r.max_budget_usd * getAppSettings(db).tokens_per_usd) };
  };
  const one = (id: unknown) => shape(db.prepare(`${SEL} WHERE id = ?`).get(id));

  app.get("/api/cards", (c) => c.json((db.prepare(`${SEL} ORDER BY position, id`).all() as any[]).map(shape)));

  app.post("/api/cards", async (c) => {
    const body = await c.req.json().catch(() => ({}));
    const title = typeof body.title === "string" ? body.title.trim() : "";
    if (!title) return c.json({ error: "title required" }, 400);
    const prompt = typeof body.prompt === "string" ? body.prompt : "";
    const info = db.prepare("INSERT INTO cards (title, prompt, run_cap) VALUES (?, ?, 2)").run(title, prompt);
    if (body.template !== undefined) {
      const t = TEMPLATES.find((x) => x.id === body.template);
      if (!t) return c.json({ error: "unknown template" }, 400);
      const keys = Object.keys(t.settings);
      db.prepare(`UPDATE cards SET ${keys.map((k) => `${k} = @${k}`).join(", ")} WHERE id = @id`)
        .run({ ...t.settings, id: info.lastInsertRowid });
    }
    return c.json(one(info.lastInsertRowid), 201);
  });

  // One handler for card edits: title, prompt, work_mode and the other settings, connectors (names), auto_run_at, token_limit.
  const patchCard = async (c: any) => {
    const body = await c.req.json().catch(() => ({}));
    const id = c.req.param("id");
    if (!db.prepare("SELECT 1 FROM cards WHERE id = ?").get(id)) return c.json({ error: "not found" }, 404);
    const sets: string[] = [];
    const vals: Record<string, string | number> = { id };
    if (body.title !== undefined) {
      if (typeof body.title !== "string" || !body.title.trim()) return c.json({ error: "title required" }, 400);
      sets.push("title = @title"); vals.title = body.title.trim();
    }
    if (body.prompt !== undefined) {
      if (typeof body.prompt !== "string") return c.json({ error: "prompt must be a string" }, 400);
      sets.push("prompt = @prompt"); vals.prompt = body.prompt;
    }
    const settingsBody: Record<string, unknown> = { ...body };
    if (body.token_limit !== undefined) {
      const n = body.token_limit;
      if (!Number.isInteger(n) || n < 1000) return c.json({ error: "token_limit must be an integer of at least 1000" }, 400);
      settingsBody.max_budget_usd = n / getAppSettings(db).tokens_per_usd; // CLI only has a USD cap
    }
    const r = validateSettings(settingsBody);
    if ("error" in r) return c.json({ error: r.error }, 400);
    for (const [k, v] of Object.entries(r.patch)) { sets.push(`${k} = @${k}`); vals[k] = v as string | number; }
    if (body.auto_run_at !== undefined) {
      const v = body.auto_run_at;
      if (typeof v !== "string" || (v !== "" && Number.isNaN(Date.parse(v)))) return c.json({ error: "auto_run_at must be an ISO date-time or empty" }, 400);
      sets.push("auto_run_at = @auto_run_at"); vals.auto_run_at = v === "" ? "" : new Date(v).toISOString();
    }
    if (body.connectors !== undefined) {
      if (!Array.isArray(body.connectors) || body.connectors.some((x: unknown) => typeof x !== "string")) return c.json({ error: "connectors must be a list of names" }, 400);
      let known: Connector[] = [];
      if (body.connectors.length) {
        try { known = await listConns(); } catch { return c.json({ error: "could not run `claude mcp list`" }, 502); }
      }
      const chosen: { name: string; target: string }[] = [];
      for (const n of new Set<string>(body.connectors)) {
        const k = known.find((x) => x.name === n);
        if (!k) return c.json({ error: `unknown connector: ${n}` }, 400);
        chosen.push({ name: k.name, target: k.target });
      }
      sets.push("connectors = @connectors"); vals.connectors = JSON.stringify(chosen);
    }
    if (sets.length) db.prepare(`UPDATE cards SET ${sets.join(", ")} WHERE id = @id`).run(vals);
    return c.json(one(id));
  };
  app.patch("/api/cards/:id", patchCard);
  app.patch("/api/cards/:id/settings", patchCard);

  // Delete a card and its runs. Refused while a run is active unless ?force=1 (stops it first), which is how a stuck card is removed.
  app.delete("/api/cards/:id", (c) => {
    const id = Number(c.req.param("id"));
    if (!db.prepare("SELECT 1 FROM cards WHERE id = ?").get(id)) return c.json({ error: "not found" }, 404);
    if (runner!.isRunning(id)) {
      if (c.req.query("force") !== "1") return c.json({ error: "card is running; stop it first" }, 409);
      runner!.stop(id);
    }
    db.transaction(() => {
      db.prepare("DELETE FROM runs WHERE card_id = ?").run(id);
      db.prepare("DELETE FROM cards WHERE id = ?").run(id);
    })();
    return c.json({ ok: true });
  });

  // Daily schedule: time "HH:MM" ('' clears) and opt-in auto_run.
  app.patch("/api/cards/:id/schedule", async (c) => {
    const body = await c.req.json().catch(() => ({}));
    const sets: string[] = []; const vals: Record<string, string | number> = { id: c.req.param("id") };
    if (body.schedule_time !== undefined) {
      if (typeof body.schedule_time !== "string" || !/^([01]\d|2[0-3]):[0-5]\d$|^$/.test(body.schedule_time)) return c.json({ error: "schedule_time must be HH:MM or empty" }, 400);
      sets.push("schedule_time = @schedule_time"); vals.schedule_time = body.schedule_time;
    }
    if (body.schedule_every_days !== undefined) {
      const n = body.schedule_every_days;
      if (!Number.isInteger(n) || n < 1 || n > 365) return c.json({ error: "schedule_every_days must be an integer 1-365" }, 400);
      sets.push("schedule_every_days = @schedule_every_days"); vals.schedule_every_days = n;
    }
    if (body.schedule_date !== undefined) {
      const d = body.schedule_date;
      if (typeof d !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(d) || addDays(d, 0) !== d) return c.json({ error: "schedule_date must be a valid YYYY-MM-DD" }, 400);
      sets.push("schedule_date = @schedule_date"); vals.schedule_date = d;
    }
    if (body.auto_run !== undefined) {
      if (typeof body.auto_run !== "boolean") return c.json({ error: "auto_run must be boolean" }, 400);
      sets.push("auto_run = @auto_run"); vals.auto_run = body.auto_run ? 1 : 0;
    }
    if (body.schedule_time && body.schedule_date === undefined) {
      // First schedule with no date chosen: start today, or tomorrow if that time has already passed.
      const now = new Date();
      sets.push("schedule_date = CASE WHEN schedule_date = '' THEN @auto_date ELSE schedule_date END");
      vals.auto_date = body.schedule_time <= localTime(now) ? addDays(localDate(now), 1) : localDate(now);
    }
    if (sets.length && db.prepare(`UPDATE cards SET ${sets.join(", ")} WHERE id = @id`).run(vals).changes === 0) return c.json({ error: "not found" }, 404);
    const card = one(c.req.param("id"));
    return card ? c.json(card) : c.json({ error: "not found" }, 404);
  });

  // Manual moves. Entering Send-To-Claude starts the auto-run timer (delay setting, 0 = off); leaving it clears the timer.
  app.post("/api/cards/:id/move", async (c) => {
    const body = await c.req.json().catch(() => ({}));
    const column = body.column;
    if (!COLUMNS.includes(column) || AUTOMATED.has(column)) return c.json({ error: "invalid column" }, 400);
    const prev = db.prepare('SELECT "column" col, auto_run_at a FROM cards WHERE id = ?').get(c.req.param("id")) as { col: string; a: string } | undefined;
    if (!prev) return c.json({ error: "not found" }, 404);
    let at = "";
    if (column === "Send-To-Claude") {
      const mins = getAppSettings(db).auto_run_delay_minutes;
      at = prev.col === "Send-To-Claude" && prev.a ? prev.a : mins > 0 ? new Date(Date.now() + mins * 60_000).toISOString() : "";
    }
    db.prepare('UPDATE cards SET "column" = ?, auto_run_at = ? WHERE id = ?').run(column, at, c.req.param("id"));
    return c.json({ ok: true });
  });

  // Gate 1 is on the server: Run always starts a plan run and the card then waits in Reviewing.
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
    const r = runner!.approvePlan(id);
    return "error" in r ? c.json({ error: r.error }, r.status) : c.json({ run: r.run }, 201);
  });

  // Wait-For-Approve decisions (gate 2). Request-changes starts another (counted) Working run.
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
    const body = await c.req.json().catch(() => ({}));
    if (typeof body.note !== "string" || !body.note.trim()) {
      return inReview(Number(c.req.param("id"))) ? c.json({ error: "note required" }, 400) : c.json({ error: "not found" }, 404);
    }
    const r = runner!.requestChanges(Number(c.req.param("id")), body.note);
    return "error" in r ? c.json({ error: r.error }, r.status) : c.json({ run: r.run }, 201);
  });

  // Answer a Needs-Input card: resumes the claude session with the reply.
  app.post("/api/cards/:id/reply", async (c) => {
    const body = await c.req.json().catch(() => ({}));
    if (typeof body.text !== "string") return c.json({ error: "text required" }, 400);
    const r = runner!.reply(Number(c.req.param("id")), body.text);
    return "error" in r ? c.json({ error: r.error }, r.status) : c.json({ run: r.run }, 201);
  });

  // User allows one more Working run (max 2 per card).
  app.post("/api/cards/:id/grant", (c) => {
    const info = db.prepare("UPDATE cards SET run_cap = run_cap + 1 WHERE id = ? AND run_cap < 2").run(c.req.param("id"));
    if (info.changes === 0) return c.json({ error: db.prepare("SELECT 1 FROM cards WHERE id = ?").get(c.req.param("id")) ? "max 2 runs per card" : "not found" }, db.prepare("SELECT 1 FROM cards WHERE id = ?").get(c.req.param("id")) ? 409 : 404);
    return c.json(one(c.req.param("id")));
  });

  app.post("/api/cards/:id/stop", (c) =>
    runner!.stop(Number(c.req.param("id"))) ? c.json({ ok: true }) : c.json({ error: "not running" }, 409));

  const RUN_COLS = "id, kind, status, exit_code, cost_usd, input_tokens, output_tokens, cache_tokens, input_tokens + output_tokens AS tokens, turns, last_activity, started_at, ended_at";
  app.get("/api/cards/:id/runs", (c) =>
    c.json(db.prepare(`SELECT ${RUN_COLS} FROM runs WHERE card_id = ? ORDER BY id DESC`).all(c.req.param("id"))));

  // Full stored transcript of one run (run history).
  app.get("/api/runs/:id", (c) => {
    const run = db.prepare(`SELECT ${RUN_COLS}, card_id, log FROM runs WHERE id = ?`).get(c.req.param("id"));
    return run ? c.json(run) : c.json({ error: "not found" }, 404);
  });

  // SSE: `log` (raw stream-json text), `progress` (turns, tokens, current action), `end`.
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
