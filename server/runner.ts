import { EventEmitter } from "node:events";
import type { Db } from "./db.js";
import { buildPlanPrompt, planSettings, spawnClaude, type Spawned } from "./claude.js";
import type { Notifier } from "./notify.js";
import { SETTING_KEYS, type CardSettings } from "./settings.js";

export const MAX_CONCURRENT_RUNS = 2; // global cap (Critical Rule 3)
export const MAX_CARD_CONCURRENT = 1; // per-card concurrent cap; per-card totals are run_cap/runs_used

export type RunResult = { run: number } | { error: string; status: 400 | 404 | 409 | 429 };

/** Server-side run lifecycle: cap check, spawn, log capture, stop, card transitions. */
export class Runner {
  private active = new Map<number, { spawned: Spawned; stopped: boolean }>();
  private bus = new EventEmitter();

  constructor(private db: Db, private bin?: string, private notify?: Notifier) { this.bus.setMaxListeners(0); }

  /** Run on a card. A card in Send-To-Claude gets a cheap plan-mode call (not counted); anything else is a counted Working run. */
  start(cardId: number, extra = ""): RunResult {
    const card = this.db.prepare(`SELECT id, prompt, "column", plan_text, run_cap, runs_used, ${SETTING_KEYS.join(", ")} FROM cards WHERE id = ?`).get(cardId) as
      (CardSettings & { id: number; prompt: string; column: string; plan_text: string; run_cap: number; runs_used: number }) | undefined;
    if (!card) return { error: "not found", status: 404 };
    if (!card.prompt.trim()) return { error: "card has no prompt", status: 400 };
    const mine = [...this.active.keys()].filter((id) => this.cardOf(id) === cardId).length;
    if (mine >= MAX_CARD_CONCURRENT) return { error: "card already running", status: 409 };
    if (this.active.size >= MAX_CONCURRENT_RUNS) return { error: "global run cap reached", status: 429 };

    const kind = card.column === "Send-To-Claude" ? "plan" : "work";
    if (kind === "work" && card.runs_used >= card.run_cap) return { error: "run limit reached for this card (max 2)", status: 429 };

    const runId = Number(this.db.prepare("INSERT INTO runs (card_id, kind) VALUES (?, ?)").run(cardId, kind).lastInsertRowid);
    this.db.prepare('UPDATE cards SET "column" = ?, runs_used = runs_used + ? WHERE id = ?')
      .run(kind === "plan" ? "Planning" : "Working", kind === "plan" ? 0 : 1, cardId);
    const spawned = kind === "plan"
      ? spawnClaude(planSettings(card), buildPlanPrompt(card.prompt), this.bin)
      : spawnClaude(card, [card.prompt, card.plan_text.trim() && `Approved plan:\n${card.plan_text}`, extra.trim() && `Changes requested after review:\n${extra}`]
          .filter(Boolean).join("\n\n"), this.bin);
    const entry = { spawned, stopped: false };
    this.active.set(runId, entry);

    let buf = "";
    let cost = 0;
    let result = "";
    const append = (text: string) => {
      this.db.prepare("UPDATE runs SET log = log || ? WHERE id = ?").run(text, runId);
      this.bus.emit(`run:${runId}`, { type: "log", text });
    };
    spawned.child.stdout?.on("data", (d: Buffer) => {
      const s = d.toString();
      append(s);
      buf += s;
      let i: number;
      while ((i = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, i); buf = buf.slice(i + 1);
        try { const j = JSON.parse(line); if (typeof j.total_cost_usd === "number") cost = j.total_cost_usd; if (j.type === "result" && typeof j.result === "string") result = j.result; } catch { /* non-JSON line */ }
      }
    });
    spawned.child.stderr?.on("data", (d: Buffer) => append(d.toString()));

    spawned.done.then(({ code, timedOut }) => {
      const status = entry.stopped ? "stopped" : timedOut ? "timeout" : code === 0 ? "done" : "failed";
      this.db.prepare("UPDATE runs SET status = ?, exit_code = ?, cost_usd = ?, ended_at = datetime('now') WHERE id = ?")
        .run(status, code, cost, runId);
      if (kind === "plan" && status === "done") {
        this.db.prepare('UPDATE cards SET "column" = \'Reviewing\', plan_text = ? WHERE id = ?').run(result, cardId);
      } else {
        this.db.prepare('UPDATE cards SET "column" = ? WHERE id = ?').run(status === "done" ? "Wait-For-Approve" : "Failed", cardId);
      }
      if (status !== "stopped" && !(kind === "plan" && status === "done")) {
        const t = (this.db.prepare("SELECT title FROM cards WHERE id = ?").get(cardId) as { title: string } | undefined)?.title;
        if (t) this.notify?.(status === "done" ? "Ready for approval" : "Run failed", `${t} (${status})`);
      }
      this.active.delete(runId);
      this.bus.emit(`run:${runId}`, { type: "end", status });
    });
    return { run: runId };
  }

  isRunning(cardId: number): boolean {
    return [...this.active.keys()].some((id) => this.cardOf(id) === cardId);
  }

  /** Kills the running process for a card. Returns false when nothing is running. */
  stop(cardId: number): boolean {
    for (const [id, e] of this.active) {
      if (this.cardOf(id) !== cardId) continue;
      e.stopped = true;
      e.spawned.child.kill("SIGKILL");
      return true;
    }
    return false;
  }

  /** Replays stored log, then relays live events. Returns unsubscribe, or null for an unknown run. */
  subscribe(runId: number, onEvent: (e: { type: "log" | "end"; text?: string; status?: string }) => void): (() => void) | null {
    const row = this.db.prepare("SELECT status, log FROM runs WHERE id = ?").get(runId) as { status: string; log: string } | undefined;
    if (!row) return null;
    if (row.log) onEvent({ type: "log", text: row.log });
    if (row.status !== "running") { onEvent({ type: "end", status: row.status }); return () => {}; }
    const h = (e: any) => onEvent(e);
    this.bus.on(`run:${runId}`, h);
    return () => this.bus.off(`run:${runId}`, h);
  }

  private cardOf(runId: number): number {
    return (this.db.prepare("SELECT card_id FROM runs WHERE id = ?").get(runId) as { card_id: number }).card_id;
  }
}
