import { useState } from "react";
import { Clock, Folder, Plus, Repeat, RotateCw } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card as UiCard } from "@/components/ui/card";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { ADDABLE, AUTOMATED, MODE_LABEL, MODELS, post, type Card } from "@/lib/api";

const tail = (p: string) => p.replace(/\/+$/, "").split("/").pop() || p;
const modelName = (m: string) => MODELS.find(([v]) => v === m)?.[1] ?? m;

/** Compact columns, roomy cards: each card shows its prompt and the settings it will run with. */
export function Board({ columns, cards, setCards, reload, onOpen, onAdd }: {
  columns: string[]; cards: Card[]; setCards: (f: (c: Card[]) => Card[]) => void;
  reload: () => Promise<void>; onOpen: (id: number) => void; onAdd: (column: string) => void;
}) {
  const [over, setOver] = useState<string | null>(null);

  async function drop(id: number, column: string) {
    setOver(null);
    if (AUTOMATED.includes(column)) return;
    setCards((cs) => cs.map((c) => (c.id === id ? { ...c, column } : c)));
    await post(`/api/cards/${id}/move`, { column });
    await reload();
  }

  return (
    <div className="flex min-h-0 flex-1 gap-2 overflow-x-auto pb-2">
      {columns.map((col) => {
        const inCol = cards.filter((c) => c.column === col);
        const auto = AUTOMATED.includes(col);
        return (
          <section key={col}
            onDragOver={(e) => { if (auto) return; e.preventDefault(); setOver(col); }}
            onDragLeave={() => setOver((o) => (o === col ? null : o))}
            onDrop={(e) => void drop(Number(e.dataTransfer.getData("text/plain")), col)}
            className={cn("flex w-[17rem] shrink-0 flex-col gap-1.5 rounded-lg border bg-muted/40 p-1.5",
              inCol.length === 0 && "w-44", auto && "bg-muted/20", over === col && "ring-2 ring-ring")}>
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
                  className="cursor-grab gap-2 rounded-lg p-3 shadow-sm transition-colors hover:bg-accent active:cursor-grabbing">
                  <p className="text-sm font-medium leading-snug">{c.title}</p>
                  {c.prompt && <p className="line-clamp-3 text-xs text-muted-foreground">{c.prompt}</p>}
                  <div className="flex flex-wrap gap-1">
                    <Badge variant="outline">{modelName(c.model) || "Default model"}</Badge>
                    <Badge variant="outline">{MODE_LABEL[c.permission_mode] ?? c.permission_mode}</Badge>
                    <Badge variant="outline">{c.max_turns} turns</Badge>
                    <Badge variant="outline">${c.max_budget_usd}</Badge>
                    <Badge variant="outline">{Math.round(c.timeout_sec / 60)} min</Badge>
                  </div>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                    {c.directory && <span className="flex min-w-0 items-center gap-1" title={c.directory}><Folder className="size-3 shrink-0" /><span className="truncate">{tail(c.directory)}</span></span>}
                    <span className="flex items-center gap-1"><RotateCw className="size-3" />{c.runs_used}/{c.run_cap} runs</span>
                    {c.schedule_time && <span className="flex items-center gap-1"><Repeat className="size-3" />every {c.schedule_every_days}d {c.schedule_time}</span>}
                    {c.cloned_from && <span className="flex items-center gap-1"><Clock className="size-3" />scheduled clone</span>}
                  </div>
                </UiCard>
              ))}
              {inCol.length === 0 && <p className="px-1 py-3 text-center text-xs text-muted-foreground">{auto ? "Filled by Claude" : "Empty"}</p>}
            </div>
          </section>
        );
      })}
    </div>
  );
}
