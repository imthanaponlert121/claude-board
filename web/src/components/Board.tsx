import { useState } from "react";
import { Clock, Folder, MessageCircleQuestion, Plug, Plus, Repeat, RotateCw, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Metrics } from "@/components/Metrics";
import { Countdown, LiveProgress, liveOf } from "@/components/Progress";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card as UiCard } from "@/components/ui/card";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { ADDABLE, AUTOMATED, MODE_LABEL, MODELS, del, fmtTokens, post, type Card } from "@/lib/api";

const tail = (p: string) => p.replace(/\/+$/, "").split("/").pop() || p;
const modelName = (m: string) => MODELS.find(([v]) => v === m)?.[1] ?? m;

/** Compact columns, roomy cards: each card shows its prompt and the settings it will run with. */
export function Board({ columns, cards, setCards, reload, onOpen, onAdd }: {
  columns: string[]; cards: Card[]; setCards: (f: (c: Card[]) => Card[]) => void;
  reload: () => Promise<void>; onOpen: (id: number) => void; onAdd: (column: string) => void;
}) {
  const [over, setOver] = useState<string | null>(null);
  const [removing, setRemoving] = useState<Card | null>(null);

  /** Removes a card even when its run is stuck: the server stops the run first (?force=1). */
  async function remove(c: Card) {
    const r = await del(`/api/cards/${c.id}?force=1`);
    if (!r.ok) toast.error((await r.json().catch(() => ({}))).error ?? `HTTP ${r.status}`);
    else toast.success("Card removed");
    await reload();
  }

  async function drop(id: number, column: string) {
    setOver(null);
    if (AUTOMATED.includes(column)) return;
    setCards((cs) => cs.map((c) => (c.id === id ? { ...c, column } : c)));
    await post(`/api/cards/${id}/move`, { column });
    await reload();
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
    <Metrics cards={cards} onOpen={onOpen} />
    <div className="flex min-h-0 flex-1 gap-2 overflow-x-auto pb-2">
      {columns.map((col) => {
        const inCol = cards.filter((c) => c.column === col);
        const auto = AUTOMATED.includes(col);
        return (
          <section key={col}
            onDragOver={(e) => { if (auto) return; e.preventDefault(); setOver(col); }}
            onDragLeave={() => setOver((o) => (o === col ? null : o))}
            onDrop={(e) => void drop(Number(e.dataTransfer.getData("text/plain")), col)}
            className={cn("flex w-72 shrink-0 flex-col gap-1.5 rounded-lg border bg-muted/40 p-1.5", auto && "bg-muted/20", over === col && "ring-2 ring-ring")}>
            <div className="flex h-7 items-center gap-1.5 px-1">
              <h2 className="truncate text-xs font-semibold uppercase tracking-wide text-muted-foreground">{col}</h2>
              <Badge variant="secondary" className="px-1.5 py-0">{inCol.length}</Badge>
              {ADDABLE.includes(col) && (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button size="icon" variant="ghost" className="ml-auto size-6" aria-label={`Add card to ${col}`} onClick={() => onAdd(col)}><Plus /></Button>
                  </TooltipTrigger>
                  <TooltipContent>Add card to {col}</TooltipContent>
                </Tooltip>
              )}
            </div>
            <div className="flex flex-1 flex-col gap-1.5 overflow-y-auto">
              {inCol.map((c) => (
                <UiCard key={c.id} draggable onDragStart={(e) => e.dataTransfer.setData("text/plain", String(c.id))}
                  onClick={() => onOpen(c.id)}
                  className={cn("group relative h-48 shrink-0 cursor-grab gap-1.5 overflow-hidden rounded-lg p-3 shadow-sm transition-colors hover:bg-accent active:cursor-grabbing",
                    c.run_status === "running" && "working-card")}>
                  <div className="flex items-start gap-2">
                    <p className="line-clamp-2 min-w-0 flex-1 text-sm font-medium leading-snug">{c.title}</p>
                    {c.needs_input && <Badge variant="destructive" className="needs-input-badge shrink-0 gap-1"><MessageCircleQuestion className="size-3" />Input</Badge>}
                    <Button size="icon" variant="ghost" aria-label={`Remove ${c.title}`} title="Remove card"
                      className="-mr-1.5 -mt-1 size-6 shrink-0 text-muted-foreground opacity-0 hover:text-destructive focus-visible:opacity-100 group-hover:opacity-100"
                      onClick={(e) => { e.stopPropagation(); setRemoving(c); }}><Trash2 /></Button>
                  </div>
                  <div className="min-h-0 flex-1 overflow-hidden">
                    {c.run_status === "running" ? <LiveProgress run={liveOf(c)} compact />
                      : c.needs_input && c.needs_input_text ? <p className="line-clamp-4 rounded bg-destructive/10 p-1.5 text-xs">{c.needs_input_text}</p>
                      : c.prompt ? <p className="line-clamp-4 text-xs text-muted-foreground">{c.prompt}</p> : null}
                  </div>
                  <div className="flex flex-nowrap gap-1 overflow-hidden">
                    <Badge variant="outline" className="shrink-0">{modelName(c.model) || "Default"}</Badge>
                    <Badge variant="outline" className="shrink-0">{MODE_LABEL[c.work_mode] ?? c.work_mode}</Badge>
                    <Badge variant="outline" className="shrink-0">{fmtTokens(c.token_limit)} tok</Badge>
                    {c.connectors.length > 0 && <Badge variant="outline" className="shrink-0" title={c.connectors.join(", ")}><Plug className="size-3" />{c.connectors.length}</Badge>}
                  </div>
                  <div className="flex h-4 items-center gap-x-3 overflow-hidden whitespace-nowrap text-xs text-muted-foreground">
                    {c.directory && <span className="flex min-w-0 items-center gap-1" title={c.directory}><Folder className="size-3 shrink-0" /><span className="truncate">{tail(c.directory)}</span></span>}
                    <span className="flex shrink-0 items-center gap-1"><RotateCw className="size-3" />{c.runs_used}/{c.run_cap}</span>
                    {c.schedule_time && <span className="flex shrink-0 items-center gap-1"><Repeat className="size-3" />{c.schedule_every_days}d {c.schedule_time}</span>}
                    {c.auto_run_at && c.column === "Send-To-Claude" && <Countdown at={c.auto_run_at} />}
                    {c.cloned_from && <span className="flex shrink-0 items-center gap-1"><Clock className="size-3" />clone</span>}
                  </div>
                </UiCard>
              ))}
              {inCol.length === 0 && <p className="px-1 py-3 text-center text-xs text-muted-foreground">{auto ? "Filled by Claude" : "Empty"}</p>}
            </div>
          </section>
        );
      })}
    </div>

    <AlertDialog open={!!removing} onOpenChange={(o) => !o && setRemoving(null)}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Remove "{removing?.title}"?</AlertDialogTitle>
          <AlertDialogDescription>
            {removing?.run_status === "running" ? "Its run is stopped first. " : ""}The card and its run history are deleted. This cannot be undone.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction onClick={() => removing && void remove(removing)}>Remove</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
    </div>
  );
}
