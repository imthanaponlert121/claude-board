export type Card = {
  id: number; title: string; prompt: string; column: string;
  directory: string; model: string; max_budget_usd: number; max_turns: number; timeout_sec: number;
  permission_mode: string; plan_text: string; run_cap: number; runs_used: number;
  schedule_time: string; schedule_every_days: number; schedule_date: string; auto_run: number; cloned_from: number | null;
};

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

export const MODE_LABEL: Record<string, string> = {
  default: "Asks first", acceptEdits: "Edits files", plan: "Read-only", bypassPermissions: "Full access",
};
