import { useEffect, useState } from "react";
import { Loader2, Timer } from "lucide-react";
import { cn } from "@/lib/utils";
import { fmtElapsed, fmtTokens, parseTime, type Card } from "@/lib/api";

/** Re-renders every second while mounted (elapsed time, countdowns). */
export function useNow(active = true) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!active) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [active]);
  return now;
}

/** Thin animated bar. Turns amber near the limit, red at it. */
export function Bar({ value, max, label }: { value: number; max: number; label: string }) {
  const pct = max > 0 ? Math.min(100, (value / max) * 100) : 0;
  return (
    <div role="progressbar" aria-label={label} aria-valuenow={Math.round(pct)} aria-valuemin={0} aria-valuemax={100} className="h-1.5 overflow-hidden rounded-full bg-muted">
      <div className={cn("h-full rounded-full transition-[width] duration-700 ease-out", pct >= 100 ? "bg-destructive" : pct >= 80 ? "bg-amber-500" : "bg-primary")} style={{ width: `${pct}%` }} />
    </div>
  );
}

export type Live = { title?: string; kind: string | null; started_at: string | null; turns: number | null; tokens: number | null; activity: string | null; max_turns: number; token_limit: number };

/** What the run is doing right now: current action, elapsed time, turns and tokens against their limits. */
export function LiveProgress({ run, compact = false }: { run: Live; compact?: boolean }) {
  const now = useNow();
  const elapsed = run.started_at ? (now - parseTime(run.started_at)) / 1000 : 0;
  return (
    <div className="grid gap-1.5" aria-live="polite">
      <p className="flex items-center gap-1.5 text-xs">
        <Loader2 className="size-3 shrink-0 animate-spin motion-reduce:animate-none" />
        <span className="min-w-0 flex-1 truncate" title={run.activity ?? ""}>{run.activity || (run.kind === "plan" ? "Planning…" : "Starting…")}</span>
        <span className="tabular-nums text-muted-foreground">{fmtElapsed(elapsed)}</span>
      </p>
      <Bar value={run.turns ?? 0} max={run.max_turns} label="Turns used" />
      {!compact && <Bar value={run.tokens ?? 0} max={run.token_limit} label="Tokens used" />}
      <p className="flex justify-between text-[11px] tabular-nums text-muted-foreground">
        <span>{run.turns ?? 0}/{run.max_turns} turns</span>
        <span>{fmtTokens(run.tokens)} / {fmtTokens(run.token_limit)} tokens</span>
      </p>
    </div>
  );
}

export const liveOf = (c: Card): Live => ({ kind: c.run_kind, started_at: c.run_started_at, turns: c.run_turns, tokens: c.run_tokens, activity: c.run_activity, max_turns: c.max_turns, token_limit: c.token_limit });

/** "Auto-runs in 12:03" for a queued card, "Auto-run due" once the time has passed. */
export function Countdown({ at }: { at: string }) {
  const now = useNow();
  const left = (Date.parse(at) - now) / 1000;
  return (
    <span className="flex items-center gap-1" title={`Plan run starts ${new Date(at).toLocaleString()}`}>
      <Timer className="size-3" />{left > 0 ? `plans in ${fmtElapsed(left)}` : "starting…"}
    </span>
  );
}
