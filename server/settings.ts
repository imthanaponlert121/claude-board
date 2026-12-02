export const PERMISSION_MODES = ["default", "acceptEdits", "plan", "bypassPermissions"] as const;

export type CardSettings = {
  directory: string;
  model: string;
  max_budget_usd: number;
  max_turns: number;
  timeout_sec: number;
  permission_mode: string;
  allowed_tools: string;
  disallowed_tools: string;
  mcp_config: string;
  extra_args: string;
};

export const SETTING_KEYS: (keyof CardSettings)[] = [
  "directory", "model", "max_budget_usd", "max_turns", "timeout_sec",
  "permission_mode", "allowed_tools", "disallowed_tools", "mcp_config", "extra_args",
];

const HARD_MAX = { budget: 50, turns: 200, timeout: 4 * 3600 };

/** Validates a partial settings patch. Returns an error string or the clean patch. */
export function validateSettings(p: Record<string, unknown>): { error: string } | { patch: Partial<CardSettings> } {
  const patch: Record<string, string | number> = {};
  for (const k of SETTING_KEYS) {
    if (!(k in p)) continue;
    const v = p[k];
    if (k === "max_budget_usd" || k === "max_turns" || k === "timeout_sec") {
      const max = k === "max_budget_usd" ? HARD_MAX.budget : k === "max_turns" ? HARD_MAX.turns : HARD_MAX.timeout;
      if (typeof v !== "number" || !(v > 0) || v > max) return { error: `${k} must be a number in (0, ${max}]` };
      if (k !== "max_budget_usd" && !Number.isInteger(v)) return { error: `${k} must be an integer` };
      patch[k] = v;
    } else {
      if (typeof v !== "string") return { error: `${k} must be a string` };
      if (k === "permission_mode" && !(PERMISSION_MODES as readonly string[]).includes(v)) return { error: "invalid permission_mode" };
      patch[k] = v.trim();
    }
  }
  if ("run_cap" in p) {
    if (p.run_cap !== 1 && p.run_cap !== 2) return { error: "run_cap must be 1 or 2" };
    patch.run_cap = p.run_cap;
  }
  return { patch: patch as Partial<CardSettings> };
}
