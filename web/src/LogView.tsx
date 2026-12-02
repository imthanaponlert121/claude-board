import { useMemo, useState } from "react";
import { parseLog, type LogEvent } from "./parseLog";

const box = { margin: "6px 0", padding: "4px 8px", borderRadius: 4 } as const;

function Event({ e }: { e: LogEvent }) {
  switch (e.kind) {
    case "system": return <div style={{ ...box, color: "#888" }}>{e.text}</div>;
    case "text": return <div style={{ ...box, whiteSpace: "pre-wrap" }}>{e.text}</div>;
    case "tool": return <div style={{ ...box, background: "#eef2f7" }}><b>{e.name}</b> <code>{e.summary}</code></div>;
    case "write": return <div style={{ ...box, background: "#e8f5e9" }}><b>Wrote</b> <code>{e.file}</code> ({e.lines} lines)</div>;
    case "edit": return (
      <div style={{ ...box, background: "#f6f6f6" }}>
        <b>Edited</b> <code>{e.file}</code>
        <pre style={{ margin: "4px 0 0", whiteSpace: "pre-wrap" }}>
          {e.oldText && <span style={{ background: "#ffd7d5", display: "block" }}>{e.oldText.split("\n").map((l) => `- ${l}`).join("\n")}</span>}
          <span style={{ background: "#d2f4d3", display: "block" }}>{e.newText.split("\n").map((l) => `+ ${l}`).join("\n")}</span>
        </pre>
      </div>
    );
    case "tool_result": return <div style={{ ...box, background: "#fdecea", color: "#900" }}>Tool error: {e.text}</div>;
    case "raw": return <div style={{ ...box, color: "#a60", fontFamily: "monospace" }}>{e.text}</div>;
    case "result": return (
      <div style={{ ...box, border: `2px solid ${e.ok ? "#2e7d32" : "#c62828"}` }}>
        <b>{e.ok ? "Finished" : "Ended with a problem"}</b> · {e.turns} turns · ${e.cost.toFixed(2)} · {e.seconds}s
        <div style={{ whiteSpace: "pre-wrap", margin: "4px 0" }}>{e.text}</div>
        {e.denials.length > 0 && (
          <div style={{ color: "#900" }}>
            Blocked (needs permission, add to Allowed tools to let it run):
            <ul style={{ margin: "2px 0" }}>{e.denials.map((d, i) => <li key={i}><b>{d.tool}</b> <code>{d.detail}</code></li>)}</ul>
          </div>
        )}
      </div>
    );
  }
}

/** Readable run output: messages, file changes and a final summary, with a toggle for the raw log. */
export function LogView({ log, pre }: { log: string; pre: React.RefObject<HTMLDivElement | null> }) {
  const [raw, setRaw] = useState(false);
  const events = useMemo(() => parseLog(log), [log]);
  return (
    <div>
      <label><input type="checkbox" checked={raw} onChange={(e) => setRaw(e.target.checked)} /> Raw log</label>
      <div ref={pre} style={{ border: "1px solid #ccc", height: 300, overflow: "auto", background: raw ? "#111" : "#fff", color: raw ? "#ddd" : "inherit" }}>
        {raw ? <pre style={{ whiteSpace: "pre-wrap", margin: 0, padding: 8 }}>{log}</pre> : events.map((e, i) => <Event key={i} e={e} />)}
      </div>
    </div>
  );
}
