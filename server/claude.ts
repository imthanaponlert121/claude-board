import { spawn, type ChildProcess } from "node:child_process";
import type { CardSettings } from "./settings.js";

/** Builds argv for `claude -p`. Budget, turn limits are always present (Critical Rule 2). */
export function buildArgs(s: CardSettings, prompt: string): string[] {
  const a = ["-p", prompt, "--output-format", "stream-json", "--verbose",
    "--max-turns", String(s.max_turns), "--max-budget-usd", String(s.max_budget_usd),
    "--permission-mode", s.permission_mode];
  if (s.model) a.push("--model", s.model);
  if (s.allowed_tools) a.push("--allowedTools", s.allowed_tools);
  if (s.disallowed_tools) a.push("--disallowedTools", s.disallowed_tools);
  if (s.mcp_config) a.push("--mcp-config", s.mcp_config);
  if (s.extra_args) a.push(...s.extra_args.split(/\s+/).filter(Boolean));
  return a;
}

export type Spawned = { child: ChildProcess; done: Promise<{ code: number | null; timedOut: boolean }> };

/** Spawns claude with a hard timeout. Binary is overridable (CLAUDE_BIN) so tests use the fake. */
export function spawnClaude(s: CardSettings, prompt: string, bin = process.env.CLAUDE_BIN ?? "claude"): Spawned {
  const child = spawn(bin, buildArgs(s, prompt), { cwd: s.directory || undefined, stdio: ["ignore", "pipe", "pipe"] });
  let timedOut = false;
  const timer = setTimeout(() => { timedOut = true; child.kill("SIGKILL"); }, s.timeout_sec * 1000);
  const done = new Promise<{ code: number | null; timedOut: boolean }>((resolve) => {
    child.on("close", (code) => { clearTimeout(timer); resolve({ code, timedOut }); });
    child.on("error", () => { clearTimeout(timer); resolve({ code: null, timedOut }); });
  });
  return { child, done };
}
