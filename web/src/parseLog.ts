/** Turns the raw `claude -p --output-format stream-json` log into readable events. */
export type LogEvent =
  | { kind: "system"; text: string }
  | { kind: "text"; text: string }
  | { kind: "edit"; file: string; oldText: string; newText: string }
  | { kind: "write"; file: string; lines: number }
  | { kind: "tool"; name: string; summary: string }
  | { kind: "tool_result"; text: string; isError: boolean }
  | { kind: "result"; ok: boolean; text: string; cost: number; turns: number; seconds: number; denials: { tool: string; detail: string }[] }
  | { kind: "raw"; text: string };

const clip = (s: string, n = 300) => (s.length > n ? `${s.slice(0, n)}…` : s);
const str = (v: unknown) => (typeof v === "string" ? v : JSON.stringify(v ?? ""));

function toolEvent(name: string, input: Record<string, unknown>): LogEvent {
  if (name === "Edit") return { kind: "edit", file: str(input.file_path), oldText: str(input.old_string), newText: str(input.new_string) };
  if (name === "Write") return { kind: "write", file: str(input.file_path), lines: str(input.content).split("\n").length };
  const main = input.command ?? input.file_path ?? input.pattern ?? input.path ?? input.url ?? input.query ?? input;
  return { kind: "tool", name, summary: clip(str(main), 200) };
}

export function parseLog(raw: string): LogEvent[] {
  const out: LogEvent[] = [];
  const lines = raw.split("\n");
  if (!raw.endsWith("\n")) lines.pop(); // last line may still be streaming
  for (const line of lines) {
    if (!line.trim()) continue;
    let j: any;
    try { j = JSON.parse(line); } catch { out.push({ kind: "raw", text: line }); continue; }
    if (j.type === "system" && j.subtype === "init") out.push({ kind: "system", text: `Started${j.model ? ` with ${j.model}` : ""}` });
    else if (j.type === "assistant") {
      for (const b of j.message?.content ?? []) {
        if (b.type === "text" && b.text?.trim()) out.push({ kind: "text", text: b.text });
        else if (b.type === "tool_use") out.push(toolEvent(b.name, b.input ?? {}));
      }
    } else if (j.type === "user") {
      for (const b of j.message?.content ?? []) {
        if (b.type !== "tool_result") continue;
        const text = Array.isArray(b.content) ? b.content.map((c: any) => c.text ?? "").join("\n") : str(b.content);
        if (b.is_error) out.push({ kind: "tool_result", text: clip(text), isError: true });
      }
    } else if (j.type === "result") {
      out.push({
        kind: "result", ok: !j.is_error && j.subtype === "success", text: str(j.result), cost: j.total_cost_usd ?? 0,
        turns: j.num_turns ?? 0, seconds: Math.round((j.duration_ms ?? 0) / 1000),
        denials: (j.permission_denials ?? []).map((d: any) => ({ tool: d.tool_name, detail: clip(str(d.tool_input?.command ?? d.tool_input?.file_path ?? d.tool_input), 160) })),
      });
    }
  }
  return out;
}
