import { EventEmitter } from "node:events";
import type { Db } from "./db.js";
import { buildPlanPrompt, planSettings, spawnClaude, writeMcpConfig, type Connector, type Spawned } from "./claude.js";
import type { Notifier } from "./notify.js";
import { RunProgress } from "./progress.js";
import { SETTING_KEYS, type CardSettings } from "./settings.js";

export const MAX_CONCURRENT_RUNS = 2; // global cap (Critical Rule 3)
export const MAX_CARD_CONCURRENT = 1; // per-card concurrent cap; per-card totals are run_cap/runs_used

export type RunResult = { run: number } | { error: string; status: 400 | 404 | 409 | 429 };
type Kind = "plan" | "work";
type CardRow = CardSettings & {
  id: number; prompt: string; column: string; plan_text: string; run_cap: number; runs_used: number;
  session_id: string; needs_input: number; connectors: string;
};
export type RunEvent = { type: "log" | "end" | "progress"; text?: string; status?: string; [k: string]: unknown };

/**
 * Server-side run lifecycle. The two human gates live here, so no API call or schedule can skip them:
 *   start()          always a plan run: Planning, then Reviewing (gate 1, waits for approval)
 *   approvePlan()    Reviewing only: the work run, which always ends in Wait-For-Approve (gate 2)
 *   requestChanges() Wait-For-Approve only: another counted work run, ends in Wait-For-Approve again
 *   reply()          Needs-input cards only: resumes the claude session, same kind as the run that asked
 */
export class Runner {
  private active = new Map<number, { spawned: Spawned; stopped: boolean }>();
  private bus = new EventEmitter();

  constructor(private db: Db, private bin?: string, private notify?: Notifier) {
    this.bus.setMaxListeners(0);
    this.recoverOrphans(); // a restart or crash leaves runs marked running with no process behind them
  }

  /** Marks runs that say "running" but have no live process as failed, and moves their Planning/Working cards to Failed. Returns the card ids freed. */
  recoverOrphans(cardId?: number): number[] {
    const live = new Set([...this.active.keys()]);
    const rows = this.db.prepare("SELECT id, card_id FROM runs WHERE status = 'running'" + (cardId ? " AND card_id = ?" : "")).all(...(cardId ? [cardId] : [])) as { id: number; card_id: number }[];
    const freed: number[] = [];
    for (const r of rows) {
      if (live.has(r.id)) continue;
      this.db.prepare("UPDATE runs SET status = 'failed', ended_at = datetime('now'), log = log || ? WHERE id = ?").run("\n[claude-board] run was orphaned (server restarted or process died) and was marked failed.\n", r.id);
      this.db.prepare("UPDATE cards SET \"column\" = 'Failed', needs_input = 0 WHERE id = ? AND \"column\" IN ('Planning', 'Working')").run(r.card_id);
      freed.push(r.card_id);
    }
    return freed;
  }

  /** Run button / auto-run / schedule. Always a plan-mode call (not counted); the card then waits in Reviewing for approval. */
  start(cardId: number): RunResult { return this.launch(cardId, "plan"); }

  /** Gate 1: only a card waiting in Reviewing can start the work run. */
  approvePlan(cardId: number): RunResult {
    const col = this.columnOf(cardId);
    if (col === undefined) return { error: "not found", status: 404 };
    if (col !== "Reviewing") return { error: "card is not in Reviewing", status: 409 };
    return this.launch(cardId, "work");
  }

  /** Gate 2 follow-up: the user asked for changes at Wait-For-Approve. Counted work run. */
  requestChanges(cardId: number, note: string): RunResult {
    const col = this.columnOf(cardId);
    if (col === undefined) return { error: "not found", status: 404 };
    if (col !== "Wait-For-Approve") return { error: "card is not in Wait-For-Approve", status: 409 };
    return this.launch(cardId, "work", { extra: note });
  }

  /** Answers a Needs-Input card by resuming its claude session. Not counted again (same run, continued). */
  reply(cardId: number, text: string): RunResult {
    const card = this.db.prepare("SELECT needs_input, session_id FROM cards WHERE id = ?").get(cardId) as { needs_input: number; session_id: string } | undefined;
    if (!card) return { error: "not found", status: 404 };
    if (!card.needs_input) return { error: "card is not waiting for input", status: 409 };
    if (!card.session_id) return { error: "no session to resume", status: 409 };
    if (!text.trim()) return { error: "reply required", status: 400 };
    const last = this.db.prepare("SELECT kind FROM runs WHERE card_id = ? ORDER BY id DESC LIMIT 1").get(cardId) as { kind: Kind } | undefined;
    return this.launch(cardId, last?.kind ?? "work", { resume: { session: card.session_id, text } });
  }

  private launch(cardId: number, kind: Kind, o: { extra?: string; resume?: { session: string; text: string } } = {}): RunResult {
    const card = this.db.prepare(`SELECT id, prompt, "column", plan_text, run_cap, runs_used, session_id, needs_input, connectors, ${SETTING_KEYS.join(", ")} FROM cards WHERE id = ?`).get(cardId) as CardRow | undefined;
    if (!card) return { error: "not found", status: 404 };
    if (!card.prompt.trim()) return { error: "card has no prompt", status: 400 };
    const mine = [...this.active.keys()].filter((id) => this.cardOf(id) === cardId).length;
    if (mine >= MAX_CARD_CONCURRENT) return { error: "card already running", status: 409 };
    if (this.active.size >= MAX_CONCURRENT_RUNS) return { error: "global run cap reached", status: 429 };
    const counted = kind === "work" && !o.resume;
    if (counted && card.runs_used >= card.run_cap) return { error: "run limit reached for this card (max 2)", status: 429 };

    const runId = Number(this.db.prepare("INSERT INTO runs (card_id, kind) VALUES (?, ?)").run(cardId, kind).lastInsertRowid);
    this.db.prepare("UPDATE cards SET \"column\" = ?, runs_used = runs_used + ?, needs_input = 0, needs_input_text = '', auto_run_at = '' WHERE id = ?")
      .run(kind === "plan" ? "Planning" : "Working", counted ? 1 : 0, cardId);

    let sel: Connector[] = [];
    try { sel = JSON.parse(card.connectors); } catch { /* bad JSON: no connectors */ }
    const mcpConfigPath = writeMcpConfig(cardId, sel);
    const prompt = o.resume ? o.resume.text
      : kind === "plan" ? buildPlanPrompt(card.prompt)
      : [card.prompt, card.plan_text.trim() && `Approved plan:\n${card.plan_text}`, o.extra?.trim() && `Changes requested after review:\n${o.extra}`].filter(Boolean).join("\n\n");
    const spawned = spawnClaude(kind === "plan" ? planSettings(card) : card, prompt, this.bin, { resume: o.resume?.session, mcpConfigPath });
    const entry = { spawned, stopped: false };
    this.active.set(runId, entry);

    const prog = new RunProgress();
    let buf = "";
    let sessionSaved = "";
    const append = (text: string) => {
      this.db.prepare("UPDATE runs SET log = log || ? WHERE id = ?").run(text, runId);
      this.bus.emit(`run:${runId}`, { type: "log", text });
    };
    const publish = () => {
      const s = prog.state;
      this.db.prepare("UPDATE runs SET input_tokens = ?, output_tokens = ?, cache_tokens = ?, turns = ?, last_activity = ? WHERE id = ?")
        .run(s.input_tokens, s.output_tokens, s.cache_tokens, s.turns, s.activity, runId);
      if (s.session_id && s.session_id !== sessionSaved) {
        sessionSaved = s.session_id;
        this.db.prepare("UPDATE cards SET session_id = ? WHERE id = ?").run(s.session_id, cardId);
      }
      this.bus.emit(`run:${runId}`, { type: "progress", turns: s.turns, input_tokens: s.input_tokens, output_tokens: s.output_tokens, cache_tokens: s.cache_tokens, activity: s.activity });
    };
    spawned.child.stdout?.on("data", (d: Buffer) => {
      const s = d.toString();
      append(s);
      buf += s;
      let i: number, changed = false;
      while ((i = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, i); buf = buf.slice(i + 1);
        if (prog.push(line)) changed = true;
      }
      if (changed) publish();
    });
    spawned.child.stderr?.on("data", (d: Buffer) => append(d.toString()));

    spawned.done.then(({ code, timedOut }) => {
      if (buf.trim() && prog.push(buf)) publish();
      const st = prog.state;
      const status = entry.stopped ? "stopped" : timedOut ? "timeout" : code === 0 ? "done" : "failed";
      this.db.prepare("UPDATE runs SET status = ?, exit_code = ?, cost_usd = ?, ended_at = datetime('now') WHERE id = ?")
        .run(status, code, st.cost, runId);
      const ask = status === "done" ? prog.needsInput(kind) : "";
      if (ask) {
        // Stays where it is (Planning/Working) until the user replies; the reply resumes the session.
        this.db.prepare("UPDATE cards SET needs_input = 1, needs_input_text = ? WHERE id = ?").run(ask, cardId);
      } else if (kind === "plan" && status === "done") {
        this.db.prepare('UPDATE cards SET "column" = \'Reviewing\', plan_text = ? WHERE id = ?').run(st.result, cardId);
      } else {
        this.db.prepare('UPDATE cards SET "column" = ? WHERE id = ?').run(status === "done" ? "Wait-For-Approve" : "Failed", cardId);
      }
      if (status !== "stopped" && !(kind === "plan" && status === "done" && !ask)) {
        const t = (this.db.prepare("SELECT title FROM cards WHERE id = ?").get(cardId) as { title: string } | undefined)?.title;
        if (t) this.notify?.(ask ? "Needs your input" : status === "done" ? "Ready for approval" : "Run failed", `${t} (${status})`);
      }
      this.active.delete(runId);
      this.bus.emit(`run:${runId}`, { type: "end", status });
    });
    return { run: runId };
  }

  isRunning(cardId: number): boolean {
    return [...this.active.keys()].some((id) => this.cardOf(id) === cardId);
  }

  /** Kills the running process for a card; a stuck run with no process is cleared instead. Returns false when nothing was running. */
  stop(cardId: number): boolean {
    for (const [id, e] of this.active) {
      if (this.cardOf(id) !== cardId) continue;
      e.stopped = true;
      e.spawned.child.kill("SIGKILL");
      return true;
    }
    return this.recoverOrphans(cardId).length > 0;
  }

  /** Replays stored log, then relays live events. Returns unsubscribe, or null for an unknown run. */
  subscribe(runId: number, onEvent: (e: RunEvent) => void): (() => void) | null {
    const row = this.db.prepare("SELECT status, log FROM runs WHERE id = ?").get(runId) as { status: string; log: string } | undefined;
    if (!row) return null;
    if (row.log) onEvent({ type: "log", text: row.log });
    if (row.status !== "running") { onEvent({ type: "end", status: row.status }); return () => {}; }
    const h = (e: RunEvent) => onEvent(e);
    this.bus.on(`run:${runId}`, h);
    return () => this.bus.off(`run:${runId}`, h);
  }

  private columnOf(cardId: number): string | undefined {
    return (this.db.prepare('SELECT "column" col FROM cards WHERE id = ?').get(cardId) as { col: string } | undefined)?.col;
  }

  private cardOf(runId: number): number {
    return (this.db.prepare("SELECT card_id FROM runs WHERE id = ?").get(runId) as { card_id: number }).card_id;
  }
}
