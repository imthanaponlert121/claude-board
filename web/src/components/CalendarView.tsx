import { useEffect, useMemo, useState } from "react";
import { CalendarPlus, ChevronLeft, ChevronRight, Download } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { getJson, type Card as BoardCard } from "@/lib/api";

type Ev = { date: string; time: string; title: string; card_id: number; kind: "scheduled" | "run"; status: string };
const pad = (n: number) => String(n).padStart(2, "0");
const ymd = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/** Google Calendar "create event" link with the card's recurrence, so one click adds it to the user's calendar. */
function googleLink(c: BoardCard) {
  const start = `${c.schedule_date.replace(/-/g, "")}T${c.schedule_time.replace(":", "")}00`;
  const [h = 0, m = 0] = c.schedule_time.split(":").map(Number);
  const end = `${c.schedule_date.replace(/-/g, "")}T${pad(Math.floor((h * 60 + m + 30) / 60) % 24)}${pad((h * 60 + m + 30) % 60)}00`;
  const weekly = c.schedule_every_days % 7 === 0;
  const q = new URLSearchParams({
    action: "TEMPLATE", text: `claude-board: ${c.title}`, dates: `${start}/${end}`,
    details: `${c.prompt.slice(0, 300)}\n\nRuns automatically from claude-board.`,
    recur: `RRULE:FREQ=${weekly ? "WEEKLY" : "DAILY"};INTERVAL=${weekly ? c.schedule_every_days / 7 : c.schedule_every_days}`,
  });
  return `https://calendar.google.com/calendar/render?${q}`;
}

/** Month grid of scheduled runs (upcoming) and runs that already happened, with links into Google Calendar. */
export function CalendarView({ cards, onOpen }: { cards: BoardCard[]; onOpen: (id: number) => void }) {
  const [month, setMonth] = useState(() => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), 1); });
  const [events, setEvents] = useState<Ev[]>([]);
  const [picked, setPicked] = useState(ymd(new Date()));
  const first = new Date(month.getFullYear(), month.getMonth(), 1 - ((month.getDay() + 6) % 7)); // grid starts on Monday
  const days = useMemo(() => Array.from({ length: 42 }, (_, i) => new Date(first.getFullYear(), first.getMonth(), first.getDate() + i)), [first.getTime()]);
  const from = ymd(days[0]!), to = ymd(days[41]!);

  useEffect(() => { void getJson<Ev[]>(`/api/calendar?from=${from}&to=${to}`).then(setEvents); }, [from, to, cards]);

  const today = ymd(new Date());
  const scheduled = cards.filter((c) => c.schedule_time && c.schedule_date);
  const dayEvents = events.filter((e) => e.date === picked);

  return (
    <div className="grid min-h-0 flex-1 gap-4 overflow-y-auto lg:grid-cols-[1fr_20rem]">
      <Card className="gap-3 py-4">
        <CardHeader className="flex-row items-center gap-2 px-4">
          <CardTitle className="mr-auto">{month.toLocaleDateString(undefined, { month: "long", year: "numeric" })}</CardTitle>
          <Button size="icon" variant="outline" aria-label="Previous month" onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() - 1, 1))}><ChevronLeft /></Button>
          <Button variant="outline" onClick={() => { const d = new Date(); setMonth(new Date(d.getFullYear(), d.getMonth(), 1)); setPicked(today); }}>Today</Button>
          <Button size="icon" variant="outline" aria-label="Next month" onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() + 1, 1))}><ChevronRight /></Button>
        </CardHeader>
        <CardContent className="px-4">
          <div className="grid grid-cols-7 gap-px overflow-hidden rounded-lg border bg-border text-xs">
            {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => <div key={d} className="bg-muted px-2 py-1 font-medium text-muted-foreground">{d}</div>)}
            {days.map((d) => {
              const k = ymd(d), list = events.filter((e) => e.date === k);
              return (
                <button key={k} onClick={() => setPicked(k)}
                  className={cn("flex min-h-20 flex-col gap-0.5 bg-background p-1.5 text-left hover:bg-accent", d.getMonth() !== month.getMonth() && "text-muted-foreground/60", picked === k && "bg-accent")}>
                  <span className={cn("w-fit rounded-full px-1.5", k === today && "bg-primary text-primary-foreground")}>{d.getDate()}</span>
                  {list.slice(0, 2).map((e, i) => (
                    <span key={i} className={cn("truncate rounded px-1", e.kind === "scheduled" ? "bg-primary/10 text-primary" : e.status === "done" ? "bg-green-500/15 text-green-700 dark:text-green-400" : "bg-destructive/15 text-destructive")}>
                      {e.time} {e.title}
                    </span>
                  ))}
                  {list.length > 2 && <span className="px-1 text-muted-foreground">+{list.length - 2} more</span>}
                </button>
              );
            })}
          </div>
        </CardContent>
      </Card>

      <div className="grid content-start gap-4">
        <Card className="gap-3 py-4">
          <CardHeader className="px-4"><CardTitle>{new Date(picked + "T00:00").toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" })}</CardTitle></CardHeader>
          <CardContent className="grid gap-1.5 px-4">
            {dayEvents.length === 0 && <p className="text-sm text-muted-foreground">Nothing on this day.</p>}
            {dayEvents.map((e, i) => (
              <button key={i} onClick={() => onOpen(e.card_id)} className="flex items-center gap-2 rounded-md border p-2 text-left text-sm hover:bg-accent">
                <span className="tabular-nums text-muted-foreground">{e.time}</span><span className="min-w-0 flex-1 truncate">{e.title}</span>
                <Badge variant={e.kind === "scheduled" ? "default" : e.status === "done" ? "secondary" : "destructive"}>{e.kind === "scheduled" ? "planned" : e.status}</Badge>
              </button>
            ))}
          </CardContent>
        </Card>

        <Card className="gap-3 py-4">
          <CardHeader className="px-4">
            <CardTitle>Google Calendar</CardTitle>
            <CardDescription>Add recurring cards to your calendar. The board stays the source of truth; Google only shows reminders.</CardDescription>
          </CardHeader>
          <CardContent className="grid gap-2 px-4">
            {scheduled.length === 0 && <p className="text-sm text-muted-foreground">No scheduled cards yet. Open a card, then Schedule.</p>}
            {scheduled.map((c) => (
              <Button key={c.id} variant="outline" className="justify-start" asChild>
                <a href={googleLink(c)} target="_blank" rel="noreferrer"><CalendarPlus /><span className="truncate">{c.title}</span></a>
              </Button>
            ))}
            <Button variant="secondary" asChild><a href="/api/calendar.ics" download="claude-board.ics"><Download /> Download all (.ics)</a></Button>
            <p className="text-xs text-muted-foreground">To subscribe instead, Google needs a public URL; this board is Tailscale/local only, so import the .ics file or use the buttons above.</p>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
