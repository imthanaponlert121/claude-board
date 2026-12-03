import { useEffect, useState } from "react";
import { AlertTriangle, CheckCircle2, Hourglass, Loader2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ScrollArea } from "@/components/ui/scroll-area";
import { fmtTokens, getJson } from "@/lib/api";
import { LiveProgress } from "./Progress";

type Run = {
  id: number; card_id: number; title: string; kind: string; status: string; started_at: string;
  tokens: number; turns: number; last_activity: string; max_turns: number; token_limit: number;
};
type Data = {
  counts: Record<string, number>; total: number; active: number; scheduled: number; tokens_today: number;
  running: Run[]; recent: Run[]; attention: { id: number; title: string; column: string; needs_input: number }[];
  days: { day: string; runs: number; ok: number; bad: number }[];
};

const stat = (label: string, value: number | string, hint: string) => (
  <Card className="gap-1 py-4">
    <CardHeader className="px-4"><CardDescription>{label}</CardDescription><CardTitle className="text-3xl tabular-nums">{value}</CardTitle></CardHeader>
    <CardContent className="px-4 text-xs text-muted-foreground">{hint}</CardContent>
  </Card>
);

/** Everything in flight at a glance: counts, running runs, cards needing a decision and 14 days of runs. */
export function Dashboard({ columns, onOpen, tick }: { columns: string[]; onOpen: (id: number) => void; tick: unknown }) {
  const [d, setD] = useState<Data | null>(null);
  useEffect(() => { void getJson<Data>("/api/dashboard").then(setD); }, [tick]); // `tick` is the board's 2 s poll, so running runs stay live
  if (!d) return <p className="text-sm text-muted-foreground">Loading…</p>;
  const max = Math.max(1, ...d.days.map((x) => x.runs));
  const waiting = d.attention.filter((a) => a.column === "Wait-For-Approve").length;

  return (
    <ScrollArea className="min-h-0 flex-1">
      <div className="grid gap-4 pr-3 pb-4">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {stat("Cards", d.total, "on the board")}
          {stat("In progress", d.active, "planning, reviewing, working, checking, waiting or failed")}
          {stat("Running now", d.running.length, `claude processes · ${fmtTokens(d.tokens_today)} tokens today`)}
          {stat("Need you", d.attention.length, `${waiting} to approve · ${d.counts["Failed"] ?? 0} failed · ${d.counts["Reviewing"] ?? 0} plans to review · ${d.attention.filter((a) => a.needs_input).length} need input`)}
        </div>

        <Card>
          <CardHeader><CardTitle>Pipeline</CardTitle><CardDescription>Cards per column</CardDescription></CardHeader>
          <CardContent className="grid gap-2">
            {columns.map((c) => (
              <div key={c} className="grid grid-cols-[9rem_1fr_2rem] items-center gap-3 text-sm">
                <span className="truncate text-muted-foreground">{c}</span>
                <div className="h-2 rounded-full bg-muted"><div className="h-2 rounded-full bg-primary" style={{ width: `${((d.counts[c] ?? 0) / Math.max(1, d.total)) * 100}%` }} /></div>
                <span className="text-right tabular-nums">{d.counts[c] ?? 0}</span>
              </div>
            ))}
          </CardContent>
        </Card>

        <div className="grid gap-4 lg:grid-cols-2">
          <Card>
            <CardHeader><CardTitle className="flex items-center gap-2"><Loader2 className="size-4" /> Working now</CardTitle></CardHeader>
            <CardContent className="grid gap-2">
              {d.running.length === 0 && <p className="text-sm text-muted-foreground">Nothing is running.</p>}
              {d.running.map((r) => (
                <button key={r.id} onClick={() => onOpen(r.card_id)} className="working-card grid gap-2 rounded-md border p-2 text-left text-sm hover:bg-accent">
                  <span className="flex items-center gap-2"><span className="min-w-0 flex-1 truncate">{r.title}</span><Badge variant="secondary">{r.kind}</Badge></span>
                  <LiveProgress run={{ kind: r.kind, started_at: r.started_at, turns: r.turns, tokens: r.tokens, activity: r.last_activity, max_turns: r.max_turns, token_limit: r.token_limit }} />
                </button>
              ))}
            </CardContent>
          </Card>
          <Card>
            <CardHeader><CardTitle className="flex items-center gap-2"><Hourglass className="size-4" /> Needs your attention</CardTitle></CardHeader>
            <CardContent className="grid gap-2">
              {d.attention.length === 0 && <p className="text-sm text-muted-foreground">All clear.</p>}
              {d.attention.map((a) => (
                <button key={a.id} onClick={() => onOpen(a.id)} className="flex items-center gap-2 rounded-md border p-2 text-left text-sm hover:bg-accent">
                  <span className="min-w-0 flex-1 truncate">{a.title}</span>
                  {a.needs_input ? <Badge variant="destructive" className="needs-input-badge">Needs input</Badge> : null}
                  <Badge variant={a.column === "Failed" ? "destructive" : "outline"}>{a.column}</Badge>
                </button>
              ))}
            </CardContent>
          </Card>
        </div>

        <div className="grid gap-4 lg:grid-cols-2">
          <Card>
            <CardHeader><CardTitle>Runs, last 14 days</CardTitle><CardDescription>{d.days.reduce((s, x) => s + x.runs, 0)} runs · {d.days.reduce((s, x) => s + x.bad, 0)} failed</CardDescription></CardHeader>
            <CardContent>
              <div className="flex h-32 items-end gap-1">
                {d.days.map((x) => (
                  <div key={x.day} className="flex h-full flex-1 flex-col justify-end" title={`${x.day}: ${x.runs} runs, ${x.bad} failed`}>
                    <div className="rounded-t bg-destructive/70" style={{ height: `${(x.bad / max) * 100}%` }} />
                    <div className={`bg-primary ${x.bad ? "" : "rounded-t"}`} style={{ height: `${((x.runs - x.bad) / max) * 100}%`, minHeight: x.runs ? 2 : 0 }} />
                  </div>
                ))}
              </div>
              <div className="mt-1 flex justify-between text-xs text-muted-foreground"><span>{d.days[0]?.day.slice(5)}</span><span>{d.days.at(-1)?.day.slice(5)}</span></div>
            </CardContent>
          </Card>
          <Card>
            <CardHeader><CardTitle>Recent runs</CardTitle><CardDescription>{d.scheduled} recurring card{d.scheduled === 1 ? "" : "s"} scheduled</CardDescription></CardHeader>
            <CardContent className="grid gap-1.5">
              {d.recent.length === 0 && <p className="text-sm text-muted-foreground">No runs yet.</p>}
              {d.recent.map((r) => (
                <button key={r.id} onClick={() => onOpen(r.card_id)} className="flex items-center gap-2 rounded-md px-1 py-1 text-left text-sm hover:bg-accent">
                  {r.status === "done" ? <CheckCircle2 className="size-4 text-green-600 dark:text-green-400" /> : <AlertTriangle className="size-4 text-destructive" />}
                  <span className="min-w-0 flex-1 truncate">{r.title}</span>
                  <span className="text-xs tabular-nums text-muted-foreground">{r.kind} · {r.status} · {fmtTokens(r.tokens)} tokens</span>
                </button>
              ))}
            </CardContent>
          </Card>
        </div>
      </div>
    </ScrollArea>
  );
}
