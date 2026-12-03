export type Card = {
  id: number; title: string; prompt: string; column: string;
  directory: string; model: string; max_budget_usd: number; max_turns: number; timeout_sec: number;
  work_mode: string; token_limit: number; connectors: string[];
  plan_text: string; run_cap: number; runs_used: number;
  schedule_time: string; schedule_every_days: number; schedule_date: string; auto_run: number; cloned_from: number | null;
  session_id: string; needs_input: boolean; needs_input_text: string; auto_run_at: string;
  // latest run, for the live progress line
  run_id: number | null; run_kind: string | null; run_status: string | null; run_started_at: string | null;
  run_turns: number | null; run_tokens: number | null; run_activity: string | null;
};

export type AppSettings = { auto_run_delay_minutes: number; tokens_per_usd: number };
export type Connector = { name: string; target: string; status: string; connected: boolean };

export const MODELS: [string, string][] = [
  ["", "Default"], ["opus", "Opus (latest)"], ["sonnet", "Sonnet (latest)"], ["haiku", "Haiku (latest)"],
  ["claude-fable-5-2", "Fable 5.2"], ["claude-opus-5-5", "Opus 5.5"], ["claude-sonnet-5-5", "Sonnet 5.5"], ["claude-haiku-5-5", "Haiku 5.5"],
];

export const AUTOMATED = ["Planning", "Working", "Checking"];

const send = (method: string) => (url: string, body?: unknown) =>
  fetch(url, { method, headers: { "content-type": "application/json" }, body: body !== undefined ? JSON.stringify(body) : undefined });
export const post = send("POST");
export const patchJson = send("PATCH");
export const del = send("DELETE");

/** Parses the response; returns the error message when the request failed. */
export async function result<T = any>(r: Response): Promise<{ ok: true; data: T } | { ok: false; error: string }> {
  const j = await r.json().catch(() => ({}));
  return r.ok ? { ok: true, data: j } : { ok: false, error: j.error ?? `HTTP ${r.status}` };
}

export type Template = { id: string; name: string; tagline: string; description: string; examples: string[] };

/** Columns that get a "+" button to add a card straight into them. */
export const ADDABLE = ["Todolist", "Send-To-Claude"];

export const getJson = async <T,>(url: string): Promise<T> => (await fetch(url)).json();

/** Work mode: what Claude may do when the approved plan is executed. */
export const WORK_MODES: { id: string; label: string; hint: string }[] = [
  { id: "plan", label: "Plan", hint: "Read-only. Claude researches and reports, nothing is changed." },
  { id: "manual", label: "Manual", hint: "Claude asks before each edit. Unattended runs stop and ask you (Needs input)." },
  { id: "auto", label: "Auto", hint: "Claude edits files on its own inside the folder." },
];
export const MODE_LABEL: Record<string, string> = Object.fromEntries(WORK_MODES.map((m) => [m.id, m.label]));

/** 12345 -> "12.3k", 1_500_000 -> "1.5M". */
export function fmtTokens(n: number | null | undefined): string {
  const v = n ?? 0;
  if (v >= 1_000_000) return `${(v / 1_000_000).toFixed(1).replace(/\.0$/, "")}M`;
  if (v >= 1000) return `${(v / 1000).toFixed(v >= 100_000 ? 0 : 1).replace(/\.0$/, "")}k`;
  return String(v);
}

/** SQLite "YYYY-MM-DD HH:MM:SS" (UTC) or ISO string -> epoch ms. */
export const parseTime = (s: string): number => Date.parse(s.includes("T") ? s : `${s.replace(" ", "T")}Z`);

/** 75 -> "1:15", 3700 -> "1:01:40". */
export function fmtElapsed(sec: number): string {
  const s = Math.max(0, Math.floor(sec)), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60);
  const pad = (n: number) => String(n).padStart(2, "0");
  return h ? `${h}:${pad(m)}:${pad(s % 60)}` : `${m}:${pad(s % 60)}`;
}

/** The command that continues this card's session in the terminal. */
export const resumeCommand = (c: Pick<Card, "directory" | "session_id">) =>
  `${c.directory ? `cd ${JSON.stringify(c.directory)} && ` : ""}claude --resume ${c.session_id}`;
