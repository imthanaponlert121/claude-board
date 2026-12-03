import { spawn, type ChildProcess } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { CardSettings } from "./settings.js";

/**
 * Card work mode -> claude --permission-mode. Unknown values fall back to the safest (plan).
 * auto = bypassPermissions: `acceptEdits` only pre-approves file edits, so every Bash/tool call still asked,
 * and a headless run has nobody to answer, so the run was denied. Turn, budget and timeout limits still apply.
 */
export const PERMISSION_FOR: Record<string, string> = { plan: "plan", manual: "default", auto: "bypassPermissions" };

export type Connector = { name: string; target: string };
export type ArgOpts = { resume?: string; mcpConfigPath?: string };

/** MCP config for the connectors a card selected. `claude mcp list` only gives "<command or url>", so that is what is rebuilt. */
export function mcpConfigFor(sel: Connector[]) {
  const mcpServers: Record<string, unknown> = {};
  for (const c of sel) {
    const key = c.name.replace(/[^\w.-]+/g, "_");
    if (/^https?:\/\//.test(c.target)) mcpServers[key] = { type: /\/sse\/?$/.test(c.target) ? "sse" : "http", url: c.target };
    else {
      const [command = "", ...args] = c.target.split(/\s+/).filter(Boolean);
      mcpServers[key] = { command, args };
    }
  }
  return { mcpServers };
}

/** Writes the per-card MCP config file (owner-only) and returns its path, or undefined when no connector is selected. */
export function writeMcpConfig(cardId: number, sel: Connector[]): string | undefined {
  if (!sel.length) return undefined;
  const dir = join(tmpdir(), "claude-board-mcp");
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const path = join(dir, `card-${cardId}.json`);
  writeFileSync(path, JSON.stringify(mcpConfigFor(sel)), { mode: 0o600 });
  return path;
}

/** Appended to every run's system prompt (plan, work, replies): the output is shown raw in the board, and every token costs. */
export const OUTPUT_RULES = [
  "Output rules for this run:",
  "- Plain text only. No markdown: no #, *, -, backticks, bold, tables or code fences. Number items as 1. 2. 3.",
  "- No greeting, no recap of the task, no narration of what you are about to do, no closing offer.",
  "- Do not create markdown, report or notes files unless the task explicitly asks for one. Report in the reply instead.",
  "- Final reply of a work run: at most 10 short lines, in this order: Done: (one line). Changed: (file names, comma separated). Checked: (what you ran and the result). Open: (only if something is unfinished or needs a decision; else omit).",
  "- Be terse. Short sentences. Do not paste code, diffs or file contents into the reply.",
].join("\n");

/** Builds argv for `claude -p`. Budget, turn limits are always present (Critical Rule 2). */
export function buildArgs(s: CardSettings, prompt: string, o: ArgOpts = {}): string[] {
  const a = ["-p", prompt, "--output-format", "stream-json", "--verbose",
    "--max-turns", String(s.max_turns), "--max-budget-usd", String(s.max_budget_usd),
    "--permission-mode", PERMISSION_FOR[s.work_mode] ?? "plan",
    "--strict-mcp-config", // only the card's own connectors load
    "--append-system-prompt", OUTPUT_RULES];
  if (o.resume) a.push("--resume", o.resume);
  if (s.model) a.push("--model", s.model);
  if (s.allowed_tools) a.push("--allowedTools", s.allowed_tools);
  if (s.disallowed_tools) a.push("--disallowedTools", s.disallowed_tools);
  if (s.mcp_config) a.push("--mcp-config", s.mcp_config);
  if (o.mcpConfigPath) a.push("--mcp-config", o.mcpConfigPath);
  if (s.extra_args) a.push(...s.extra_args.split(/\s+/).filter(Boolean));
  return a;
}

export type Spawned = { child: ChildProcess; done: Promise<{ code: number | null; timedOut: boolean }> };

/** Spawns claude with a hard timeout. Binary is overridable (CLAUDE_BIN) so tests use the fake. */
export function spawnClaude(s: CardSettings, prompt: string, bin = process.env.CLAUDE_BIN ?? "claude", o: ArgOpts = {}): Spawned {
  const child = spawn(bin, buildArgs(s, prompt, o), { cwd: s.directory || undefined, stdio: ["ignore", "pipe", "pipe"] });
  let timedOut = false;
  const timer = setTimeout(() => { timedOut = true; child.kill("SIGKILL"); }, s.timeout_sec * 1000);
  const done = new Promise<{ code: number | null; timedOut: boolean }>((resolve) => {
    child.on("close", (code) => { clearTimeout(timer); resolve({ code, timedOut }); });
    child.on("error", () => { clearTimeout(timer); resolve({ code: null, timedOut }); });
  });
  return { child, done };
}

/** Prompt for the Planning stage: review the task first, then write one final plan. Never asks the user anything. */
export function buildPlanPrompt(task: string): string {
  return [
    "You are in the Planning stage. Work in two steps, silently.",
    "Step 1: review the task below. Work out what is being asked, what is unclear or missing, and which parts of the project it touches (read files if needed, change nothing).",
    "Step 2: write the plan that fulfils the reviewed task.",
    "",
    "Rules:",
    "- Do not ask the user any question. Where something is unclear, pick the most reasonable option and list it under Assumptions.",
    "- Your whole reply is the final plan, in plain text only (no markdown symbols such as #, *, backticks or tables). Use short labelled sections: Goal (one line), Assumptions (only real ones), Steps (numbered, one line each, at most 8), Files likely to change (comma separated), How to check it works (one line). Keep the whole plan under 25 lines.",
    "- Do not include your review notes, greetings or any text outside the plan.",
    "",
    "Task:",
    task,
  ].join("\n");
}

/** Settings for the plan call: plan mode, and the interactive question tool is off since nobody can answer in a headless run. */
export function planSettings<T extends CardSettings>(s: T): T {
  const off = ["AskUserQuestion", s.disallowed_tools].filter(Boolean).join(" ");
  return { ...s, work_mode: "plan", disallowed_tools: off };
}
