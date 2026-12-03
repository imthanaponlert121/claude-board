import type { Db } from "./db.js";
import type { Runner } from "./runner.js";
import { SETTING_KEYS } from "./settings.js";

export const DAILY_AUTO_CAP = Number(process.env.AUTO_DAILY_CAP ?? 3); // max auto-started clones per day (token safety)

const pad = (n: number) => String(n).padStart(2, "0");
export const localDate = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const addDays = (date: string, n: number) => {
  const [y = 0, m = 1, d = 1] = date.split("-").map(Number);
  return localDate(new Date(y, m - 1, d + n));
};
export const localTime = (d: Date) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;

/** Clones every due scheduled card (next run date reached, time passed) and moves its next run date forward by the card's interval. Auto-run clones go to Send-To-Claude and start a plan run, within the daily cap. */
export function tick(db: Db, runner: Runner, now = new Date(), cap = DAILY_AUTO_CAP): number[] {
  const today = localDate(now);
  const due = db.prepare(
    `SELECT id, title, prompt, auto_run, connectors, ${SETTING_KEYS.join(", ")}, schedule_every_days FROM cards
     WHERE schedule_time != '' AND schedule_date != ''
       AND (schedule_date < @today OR (schedule_date = @today AND schedule_time <= @time))`,
  ).all({ today, time: localTime(now) }) as any[];
  const made: number[] = [];
  for (const src of due) {
    db.prepare("UPDATE cards SET schedule_date = ? WHERE id = ?").run(addDays(today, src.schedule_every_days), src.id);
    const cols = ["title", "prompt", "cloned_from", "connectors", ...SETTING_KEYS];
    const info = db.prepare(`INSERT INTO cards (${cols.join(", ")}, run_cap) VALUES (${cols.map((c) => "@" + c).join(", ")}, 2)`)
      .run({ ...src, cloned_from: src.id });
    const id = Number(info.lastInsertRowid);
    made.push(id);
    const used = (db.prepare("SELECT count(*) n FROM cards WHERE auto_started_on = ?").get(today) as { n: number }).n;
    if (src.auto_run && used < cap) {
      db.prepare(`UPDATE cards SET "column" = 'Send-To-Claude', auto_started_on = ? WHERE id = ?`).run(today, id);
      const r = runner.start(id);
      if ("error" in r) db.prepare(`UPDATE cards SET "column" = 'Todolist', auto_started_on = '' WHERE id = ?`).run(id);
    }
  }
  return made;
}

/** Send-To-Claude cards whose auto_run_at has passed get a plan run (never a work run: the approval gates still apply). Returns the card ids started. */
export function autoRunDue(db: Db, runner: Runner, now = new Date()): number[] {
  const due = db.prepare(`SELECT id FROM cards WHERE "column" = 'Send-To-Claude' AND auto_run_at != '' AND auto_run_at <= ? ORDER BY auto_run_at, id`)
    .all(now.toISOString()) as { id: number }[];
  const started: number[] = [];
  for (const { id } of due) {
    const r = runner.start(id);
    if ("run" in r) started.push(id);
    else if (r.status !== 429 && r.status !== 409) db.prepare("UPDATE cards SET auto_run_at = '' WHERE id = ?").run(id); // cannot ever start (e.g. no prompt): stop retrying
  }
  return started; // 429 (global cap) keeps auto_run_at so the next tick retries
}

export function startScheduler(db: Db, runner: Runner, everyMs = 30_000) {
  const t = setInterval(() => { tick(db, runner); autoRunDue(db, runner); }, everyMs);
  t.unref();
  return () => clearInterval(t);
}
