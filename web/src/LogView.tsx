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
        <b>{e.ok ? "Finished" : "Ended with a problem"}</b> · {e.turns} turns · {e.seconds}s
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

const TABS = ["Timeline", "Changes", "Commands", "Result", "Raw"] as const;
type Tab = (typeof TABS)[number];
const show: Record<Exclude<Tab, "Raw">, (e: LogEvent) => boolean> = {
  Timeline: () => true,
  Changes: (e) => e.kind === "edit" || e.kind === "write",
  Commands: (e) => e.kind === "tool" || e.kind === "tool_result",
  Result: (e) => e.kind === "result",
};

/** Readable run output in tabs: timeline, file changes, commands, final result, and the raw log. */
export function LogView({ log, pre }: { log: string; pre: React.RefObject<HTMLDivElement> }) {
  const [tab, setTab] = useState<Tab>("Timeline");
  const events = useMemo(() => parseLog(log), [log]);
  const count = (t: Tab) => (t === "Raw" ? 0 : events.filter(show[t]).length);
  const shown = tab === "Raw" ? [] : events.filter(show[tab]);
  return (
    <div>
      <div>
        {TABS.map((t) => (
          <button key={t} onClick={() => setTab(t)} style={{ fontWeight: t === tab ? "bold" : "normal", marginRight: 4 }}>
            {t}{t !== "Raw" && t !== "Timeline" && count(t) > 0 ? ` (${count(t)})` : ""}
          </button>
        ))}
      </div>
      <div ref={pre} style={{ border: "1px solid #ccc", height: 300, overflow: "auto", background: tab === "Raw" ? "#111" : "#fff", color: tab === "Raw" ? "#ddd" : "inherit" }}>
        {tab === "Raw" ? <pre style={{ whiteSpace: "pre-wrap", margin: 0, padding: 8 }}>{log}</pre>
          : shown.length ? shown.map((e, i) => <Event key={i} e={e} />) : <div style={{ ...box, color: "#888" }}>Nothing here yet.</div>}
      </div>
    </div>
  );
}
