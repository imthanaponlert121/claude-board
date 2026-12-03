import { useMemo, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { parseLog, type LogEvent } from "./parseLog";

const box = "rounded-md px-3 py-2 text-sm";

function Event({ e }: { e: LogEvent }) {
  switch (e.kind) {
    case "system": return <div className={`${box} text-muted-foreground`}>{e.text}</div>;
    case "text": return <div className={`${box} whitespace-pre-wrap`}>{e.text}</div>;
    case "tool": return <div className={`${box} bg-muted`}><b>{e.name}</b> <code className="text-xs">{e.summary}</code></div>;
    case "write": return <div className={`${box} bg-emerald-50 dark:bg-emerald-950`}><b>Wrote</b> <code className="text-xs">{e.file}</code> ({e.lines} lines)</div>;
    case "edit": return (
      <div className={`${box} bg-muted/50`}>
        <b>Edited</b> <code className="text-xs">{e.file}</code>
        <pre className="mt-1 whitespace-pre-wrap text-xs">
          {e.oldText && <span className="block bg-red-100 dark:bg-red-950">{e.oldText.split("\n").map((l) => `- ${l}`).join("\n")}</span>}
          <span className="block bg-emerald-100 dark:bg-emerald-950">{e.newText.split("\n").map((l) => `+ ${l}`).join("\n")}</span>
        </pre>
      </div>
    );
    case "tool_result": return <div className={`${box} bg-destructive/10 text-destructive`}>Tool error: {e.text}</div>;
    case "raw": return <div className={`${box} font-mono text-xs text-amber-700 dark:text-amber-400`}>{e.text}</div>;
    case "result": return (
      <div className={`${box} border-2 ${e.ok ? "border-emerald-600 dark:border-emerald-500" :"border-destructive"}`}>
        <b>{e.ok ? "Finished" : "Ended with a problem"}</b> · {e.turns} turns · {e.seconds}s
        <div className="my-1 whitespace-pre-wrap">{e.text}</div>
        {e.denials.length > 0 && (
          <div className="text-destructive">
            Blocked (needs permission, add to Allowed tools to let it run):
            <ul className="list-disc pl-5">{e.denials.map((d, i) => <li key={i}><b>{d.tool}</b> <code className="text-xs">{d.detail}</code></li>)}</ul>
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
    <Tabs value={tab} onValueChange={(v) => setTab(v as Tab)}>
      <TabsList>
        {TABS.map((t) => (
          <TabsTrigger key={t} value={t}>
            {t}{t !== "Raw" && t !== "Timeline" && count(t) > 0 && <Badge variant="secondary" className="ml-1.5 px-1.5 py-0">{count(t)}</Badge>}
          </TabsTrigger>
        ))}
      </TabsList>
      <div ref={pre} className={`h-80 overflow-auto rounded-md border ${tab === "Raw" ? "bg-zinc-950 text-zinc-200" : ""}`}>
        {tab === "Raw" ? <pre className="whitespace-pre-wrap p-3 font-mono text-xs">{log}</pre>
          : shown.length ? <div className="space-y-1 p-2">{shown.map((e, i) => <Event key={i} e={e} />)}</div>
          : <div className={`${box} text-muted-foreground`}>Nothing here yet.</div>}
      </div>
    </Tabs>
  );
}
