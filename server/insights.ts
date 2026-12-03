import { execFile } from "node:child_process";
import type { Db } from "./db.js";
import { addDays, localDate } from "./scheduler.js";
import { getAppSettings } from "./appSettings.js";

const ACTIVE = ["Planning", "Reviewing", "Working", "Checking", "Wait-For-Approve", "Failed"];

/** Board-wide numbers for the dashboard: cards per column, running runs, recent runs and runs per day. */
export function dashboard(db: Db, now = new Date()) {
  const counts = db.prepare(`SELECT "column" AS col, count(*) AS n FROM cards GROUP BY "column"`).all() as { col: string; n: number }[];
  const runSel = `SELECT r.id, r.card_id, c.title, r.kind, r.status, r.cost_usd, r.input_tokens + r.output_tokens AS tokens, r.turns, r.last_activity,
                  c.max_turns, CAST(c.max_budget_usd * @rate AS INTEGER) AS token_limit, r.started_at, r.ended_at
                  FROM runs r JOIN cards c ON c.id = r.card_id`;
  const rate = { rate: getAppSettings(db).tokens_per_usd };
  const running = db.prepare(`${runSel} WHERE r.status = 'running' ORDER BY r.id DESC`).all(rate);
  const recent = db.prepare(`${runSel} WHERE r.status != 'running' ORDER BY r.id DESC LIMIT 8`).all(rate);
  const attention = db.prepare(
    `SELECT id, title, "column", needs_input FROM cards WHERE "column" IN ('Wait-For-Approve', 'Failed', 'Reviewing') OR needs_input = 1 ORDER BY position, id`,
  ).all();
  const tokensToday = (db.prepare(
    `SELECT coalesce(sum(input_tokens + output_tokens), 0) AS n FROM runs WHERE date(started_at, 'localtime') = ?`,
  ).get(localDate(now)) as { n: number }).n;
  const since = addDays(localDate(now), -13);
  const perDay = db.prepare(
    `SELECT date(started_at, 'localtime') AS day, count(*) AS runs, sum(status = 'done') AS ok, sum(status IN ('failed', 'timeout')) AS bad
     FROM runs WHERE date(started_at, 'localtime') >= ? GROUP BY day`,
  ).all(since) as { day: string; runs: number; ok: number; bad: number }[];
  const days = Array.from({ length: 14 }, (_, i) => {
    const day = addDays(since, i);
    return perDay.find((d) => d.day === day) ?? { day, runs: 0, ok: 0, bad: 0 };
  });
  const scheduled = db.prepare(
    `SELECT count(*) AS n FROM cards WHERE schedule_time != '' AND cloned_from IS NULL`,
  ).get() as { n: number };
  return {
    counts: Object.fromEntries(counts.map((c) => [c.col, c.n])),
    total: counts.reduce((s, c) => s + c.n, 0),
    active: counts.filter((c) => ACTIVE.includes(c.col)).reduce((s, c) => s + c.n, 0),
    scheduled: scheduled.n,
    tokens_today: tokensToday,
    running, recent, attention, days,
  };
}

export type CalEvent = { date: string; time: string; title: string; card_id: number; kind: "scheduled" | "run"; status: string };

/** Calendar entries between two dates (inclusive): upcoming occurrences of scheduled cards and runs that already happened. */
export function calendarEvents(db: Db, from: string, to: string): CalEvent[] {
  const out: CalEvent[] = [];
  const cards = db.prepare(
    `SELECT id, title, schedule_time, schedule_date, schedule_every_days FROM cards WHERE schedule_time != '' AND schedule_date != ''`,
  ).all() as { id: number; title: string; schedule_time: string; schedule_date: string; schedule_every_days: number }[];
  for (const c of cards) {
    let d = c.schedule_date;
    for (let i = 0; i < 1000 && d <= to; i++, d = addDays(d, Math.max(1, c.schedule_every_days))) {
      if (d >= from) out.push({ date: d, time: c.schedule_time, title: c.title, card_id: c.id, kind: "scheduled", status: "scheduled" });
    }
  }
  const runs = db.prepare(
    `SELECT r.card_id, c.title, r.status, date(r.started_at, 'localtime') AS day, substr(time(r.started_at, 'localtime'), 1, 5) AS t
     FROM runs r JOIN cards c ON c.id = r.card_id WHERE day BETWEEN ? AND ?`,
  ).all(from, to) as { card_id: number; title: string; status: string; day: string; t: string }[];
  for (const r of runs) out.push({ date: r.day, time: r.t, title: r.title, card_id: r.card_id, kind: "run", status: r.status });
  return out.sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time));
}

const icsText = (s: string) => s.replace(/\\/g, "\\\\").replace(/[,;]/g, (m) => "\\" + m).replace(/\r?\n/g, "\\n");

/** iCalendar feed of recurring scheduled cards; Google Calendar can import or subscribe to it. */
export function scheduleIcs(db: Db, now = new Date()): string {
  const stamp = now.toISOString().replace(/[-:]/g, "").replace(/\.\d+/, "");
  const cards = db.prepare(
    `SELECT id, title, prompt, schedule_time, schedule_date, schedule_every_days FROM cards WHERE schedule_time != '' AND schedule_date != ''`,
  ).all() as { id: number; title: string; prompt: string; schedule_time: string; schedule_date: string; schedule_every_days: number }[];
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//claude-board//schedule//EN", "CALSCALE:GREGORIAN", "X-WR-CALNAME:claude-board"];
  for (const c of cards) {
    const start = `${c.schedule_date.replace(/-/g, "")}T${c.schedule_time.replace(":", "")}00`;
    const weekly = c.schedule_every_days % 7 === 0;
    lines.push(
      "BEGIN:VEVENT", `UID:card-${c.id}@claude-board`, `DTSTAMP:${stamp}`, `DTSTART:${start}`, "DURATION:PT30M",
      `RRULE:FREQ=${weekly ? "WEEKLY" : "DAILY"};INTERVAL=${weekly ? c.schedule_every_days / 7 : c.schedule_every_days}`,
      `SUMMARY:${icsText(c.title)}`, `DESCRIPTION:${icsText(c.prompt.slice(0, 500))}`, "END:VEVENT",
    );
  }
  lines.push("END:VCALENDAR");
  return lines.join("\r\n") + "\r\n";
}

export type Connector = { name: string; target: string; status: string; connected: boolean };

/** Parses `claude mcp list` lines: "<name>: <command or url> - <status>". */
export function parseConnectors(out: string): Connector[] {
  const found: Connector[] = [];
  for (const line of out.split("\n")) {
    const m = /^(.+?): (.+) - (.+)$/.exec(line.trim());
    if (!m) continue;
    const status = m[3]!.replace(/^[^\p{L}]+/u, "");
    found.push({ name: m[1]!, target: m[2]!, status, connected: /^connected/i.test(status) });
  }
  return found;
}

let cache: { at: number; bin: string; data: Connector[] } | null = null;

/** Everything `claude mcp list` reports: local MCP servers and claude.ai connectors. Cached for a minute (it health-checks each server). */
export function listConnectors(bin = process.env.CLAUDE_BIN ?? "claude", ttlMs = 60_000): Promise<Connector[]> {
  if (cache && cache.bin === bin && Date.now() - cache.at < ttlMs) return Promise.resolve(cache.data);
  return new Promise((resolve, reject) => {
    execFile(bin, ["mcp", "list"], { timeout: 30_000, maxBuffer: 1 << 20 }, (err, stdout) => {
      if (err && !stdout) return reject(err);
      const data = parseConnectors(String(stdout));
      cache = { at: Date.now(), bin, data };
      resolve(data);
    });
  });
}
