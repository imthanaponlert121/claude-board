import { useEffect, useRef, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { LogView } from "@/LogView";
import { fmtTokens } from "@/lib/api";

type RunRow = { id: number; kind: string; status: string; started_at: string; tokens: number; turns: number };

/** Past runs of a card; click one to read its full transcript. */
export function History({ cardId, refresh }: { cardId: number; refresh: string }) {
  const [runs, setRuns] = useState<RunRow[]>([]);
  const [open, setOpen] = useState<number | null>(null);
  const [log, setLog] = useState("");
  const pre = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let live = true;
    setOpen(null);
    void fetch(`/api/cards/${cardId}/runs`).then((r) => r.json()).then((r) => { if (live) setRuns(r); });
    return () => { live = false; };
  }, [cardId, refresh]);
  async function show(id: number) {
    if (open === id) return setOpen(null);
    setOpen(id);
    setLog((await (await fetch(`/api/runs/${id}`)).json()).log);
  }
  if (!runs.length) return <p className="text-sm text-muted-foreground">No runs yet.</p>;
  return (
    <div className="space-y-2">
      <ul className="space-y-1">
        {runs.map((r) => (
          <li key={r.id}>
            <Button variant={open === r.id ? "secondary" : "ghost"} size="sm" className="w-full justify-start gap-2" onClick={() => void show(r.id)}>
              <span>#{r.id}</span>
              <Badge variant="outline">{r.kind}</Badge>
              <Badge variant={r.status === "done" ? "secondary" : r.status === "running" ? "default" : "destructive"}>{r.status}</Badge>
              <span className="ml-auto text-xs tabular-nums text-muted-foreground">{fmtTokens(r.tokens)} tokens · {r.turns} turns · {r.started_at}</span>
            </Button>
          </li>
        ))}
      </ul>
      {open !== null && <LogView log={log} pre={pre} />}
    </div>
  );
}
