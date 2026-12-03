import { AlertTriangle, CheckCheck, Cpu, Loader2, MessageCircleQuestion, ScrollText } from "lucide-react";
import { cn } from "@/lib/utils";
import { fmtTokens, type Card } from "@/lib/api";

const GLOBAL_SLOTS = 2; // mirrors the server's global run cap

function Tile({ icon, label, value, hint, tone }: { icon: React.ReactNode; label: string; value: React.ReactNode; hint?: string; tone?: "warn" | "bad" | "live" }) {
  return (
    <div className={cn("flex min-w-32 items-center gap-2 rounded-lg border bg-card px-3 py-1.5", tone === "bad" && "border-destructive/50", tone === "warn" && "border-amber-500/50", tone === "live" && "border-ring")}>
      <span className="text-muted-foreground [&_svg]:size-4">{icon}</span>
      <div className="leading-tight">
        <p className="text-base font-semibold tabular-nums">{value}</p>
        <p className="text-[11px] text-muted-foreground" title={hint}>{label}</p>
      </div>
    </div>
  );
}

/** Live numbers from the cards already polled every 2 s, so the board shows progress without opening the dashboard. */
export function Metrics({ cards, onOpen }: { cards: Card[]; onOpen: (id: number) => void }) {
  const running = cards.filter((c) => c.run_status === "running");
  const planning = running.filter((c) => c.run_kind === "plan").length;
  const working = running.length - planning;
  const input = cards.filter((c) => c.needs_input).length;
  const approve = cards.filter((c) => c.column === "Reviewing" || c.column === "Wait-For-Approve").length;
  const failed = cards.filter((c) => c.column === "Failed").length;
  const inFlight = running.reduce((n, c) => n + (c.run_tokens ?? 0), 0);

  return (
    <div className="grid gap-2" aria-label="Live metrics">
      <div className="flex flex-wrap gap-2">
        <Tile icon={<Cpu />} label={`run slots (max ${GLOBAL_SLOTS})`} value={`${running.length}/${GLOBAL_SLOTS}`} tone={running.length ? "live" : undefined} />
        <Tile icon={<ScrollText />} label="planning" value={planning} />
        <Tile icon={<Loader2 className={working ? "animate-spin motion-reduce:animate-none" : ""} />} label="working" value={working} />
        <Tile icon={<MessageCircleQuestion />} label="needs your input" value={input} tone={input ? "warn" : undefined} />
        <Tile icon={<CheckCheck />} label="waiting approval" value={approve} tone={approve ? "warn" : undefined} hint="Reviewing plans and finished work" />
        <Tile icon={<AlertTriangle />} label="failed" value={failed} tone={failed ? "bad" : undefined} />
        <Tile icon={<Cpu />} label="tokens in flight" value={fmtTokens(inFlight)} hint="Tokens used by the runs active right now" />
      </div>
      {running.length > 0 && (
        <ul className="flex flex-wrap gap-2 text-xs">
          {running.map((c) => (
            <li key={c.id}>
              <button onClick={() => onOpen(c.id)} className="flex max-w-80 items-center gap-1.5 rounded-md bg-muted px-2 py-1 hover:bg-accent">
                <Loader2 className="size-3 shrink-0 animate-spin motion-reduce:animate-none" />
                <span className="truncate font-medium">{c.title}</span>
                <span className="truncate text-muted-foreground">{c.run_activity || (c.run_kind === "plan" ? "Planning…" : "Starting…")}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
