import type { Db } from "./db.js";

/** Global (board-wide) settings stored in the `settings` table. */
export const APP_DEFAULTS = { auto_run_delay_minutes: 60, tokens_per_usd: 200_000 };
export type AppSettings = typeof APP_DEFAULTS;

export function getAppSettings(db: Db): AppSettings {
  const out: AppSettings = { ...APP_DEFAULTS };
  for (const r of db.prepare("SELECT key, value FROM settings").all() as { key: string; value: string }[]) {
    const n = Number(r.value);
    if (r.key in out && Number.isFinite(n)) (out as Record<string, number>)[r.key] = n;
  }
  return out;
}

/** auto_run_delay_minutes: 0 turns auto-run off, max 1 week. tokens_per_usd: rate used to turn a token limit into the CLI's USD cap. */
export function validateAppSettings(p: Record<string, unknown>): { error: string } | { patch: Partial<AppSettings> } {
  const patch: Partial<AppSettings> = {};
  if (p.auto_run_delay_minutes !== undefined) {
    const v = p.auto_run_delay_minutes;
    if (!Number.isInteger(v) || (v as number) < 0 || (v as number) > 10080) return { error: "auto_run_delay_minutes must be an integer 0-10080 (0 = off)" };
    patch.auto_run_delay_minutes = v as number;
  }
  if (p.tokens_per_usd !== undefined) {
    const v = p.tokens_per_usd;
    if (!Number.isInteger(v) || (v as number) < 1000 || (v as number) > 100_000_000) return { error: "tokens_per_usd must be an integer 1000-100000000" };
    patch.tokens_per_usd = v as number;
  }
  return { patch };
}

export function saveAppSettings(db: Db, patch: Partial<AppSettings>) {
  const st = db.prepare("INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value");
  for (const [k, v] of Object.entries(patch)) st.run(k, String(v));
}
