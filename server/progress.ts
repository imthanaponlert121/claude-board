/** Reads the `claude -p --output-format stream-json` lines of one run: session id, token totals, turns, the live "current action" and needs-input detection. */
export type ProgressState = {
  session_id: string;
  input_tokens: number;
  output_tokens: number;
  cache_tokens: number;
  turns: number;
  activity: string;
  result: string;
  cost: number;
  isError: boolean;
  asked: string; // question text from an AskUserQuestion tool call
  denials: { tool_name: string; tool_input?: any }[];
};

const clip = (s: string, n = 140) => { const t = s.replace(/\s+/g, " ").trim(); return t.length > n ? t.slice(0, n - 1) + "…" : t; };

function describeTool(name: string, input: any): string {
  const arg = input?.file_path ?? input?.path ?? input?.command ?? input?.pattern ?? input?.url ?? input?.query ?? input?.description ?? "";
  return clip(`Using ${name}${arg ? `: ${String(arg)}` : ""}`);
}

export class RunProgress {
  state: ProgressState = { session_id: "", input_tokens: 0, output_tokens: 0, cache_tokens: 0, turns: 0, activity: "", result: "", cost: 0, isError: false, asked: "", denials: [] };
  private perMessage = new Map<string, { i: number; o: number; c: number }>();
  private final = false; // the result line carries the authoritative totals

  /** Feeds one line. Returns true when something visible changed. Non-JSON lines are ignored. */
  push(line: string): boolean {
    let j: any;
    try { j = JSON.parse(line); } catch { return false; }
    if (!j || typeof j !== "object") return false;
    const s = this.state; let changed = false;
    if (typeof j.session_id === "string" && j.session_id && j.session_id !== s.session_id) { s.session_id = j.session_id; changed = true; }

    if (j.type === "assistant" && j.message) {
      const m = j.message, u = m.usage;
      const key = String(m.id ?? `n${this.perMessage.size}`);
      if (u && !this.final) {
        this.perMessage.set(key, { i: u.input_tokens ?? 0, o: u.output_tokens ?? 0, c: (u.cache_read_input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0) });
        let i = 0, o = 0, c = 0;
        for (const v of this.perMessage.values()) { i += v.i; o += v.o; c += v.c; }
        s.input_tokens = i; s.output_tokens = o; s.cache_tokens = c; s.turns = this.perMessage.size;
        changed = true;
      }
      for (const b of Array.isArray(m.content) ? m.content : []) {
        if (b.type === "tool_use") {
          s.activity = describeTool(b.name, b.input);
          if (b.name === "AskUserQuestion") s.asked = questionText(b.input) || s.asked;
          changed = true;
        } else if (b.type === "text" && typeof b.text === "string" && b.text.trim()) { s.activity = clip(b.text); changed = true; }
      }
    } else if (j.type === "result") {
      const u = j.usage;
      if (u) {
        s.input_tokens = u.input_tokens ?? s.input_tokens; s.output_tokens = u.output_tokens ?? s.output_tokens;
        s.cache_tokens = (u.cache_read_input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0);
      }
      if (typeof j.num_turns === "number") s.turns = j.num_turns;
      if (typeof j.total_cost_usd === "number") s.cost = j.total_cost_usd;
      if (typeof j.result === "string") s.result = j.result;
      s.isError = !!j.is_error;
      s.denials = Array.isArray(j.permission_denials) ? j.permission_denials.filter((d: any) => d && d.tool_name !== "ExitPlanMode") : [];
      this.final = true; changed = true;
    }
    return changed;
  }

  /** Text of what Claude is waiting on, or "" when the run needs nothing from the user.
   *  Signals: a denied tool call (headless runs cannot approve prompts), an AskUserQuestion call, or (work runs only) a final answer that ends in a question. */
  needsInput(kind: "plan" | "work"): string {
    const s = this.state;
    if (s.isError) return "";
    const ask = s.denials.find((d) => d.tool_name === "AskUserQuestion");
    if (ask) return questionText(ask.tool_input) || s.asked || "Claude asked a question.";
    if (s.denials.length) {
      const list = [...new Set(s.denials.map((d) => describeDenied(d)))].slice(0, 5).join("; ");
      return `Claude needs permission: ${list}. Reply to allow it or give other instructions.`;
    }
    if (s.asked) return s.asked;
    if (kind === "work") {
      const last = s.result.trim().split(/\n/).filter(Boolean).pop() ?? "";
      if (/[?？]$/.test(last)) return s.result.trim();
    }
    return "";
  }
}

function questionText(input: any): string {
  const qs = Array.isArray(input?.questions) ? input.questions : [];
  return qs.map((q: any) => q?.question).filter(Boolean).join("\n") || (typeof input?.question === "string" ? input.question : "");
}

function describeDenied(d: { tool_name: string; tool_input?: any }): string {
  const i = d.tool_input ?? {};
  const arg = i.file_path ?? i.command ?? i.path ?? "";
  return clip(`${d.tool_name}${arg ? ` ${String(arg)}` : ""}`, 80);
}
