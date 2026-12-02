import { useCallback, useEffect, useRef, useState } from "react";
import { CalendarDays, KanbanSquare, LayoutDashboard, Plug } from "lucide-react";
import { Toaster } from "@/components/ui/sonner";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { TooltipProvider } from "@/components/ui/tooltip";
import { Board } from "@/components/Board";
import { CalendarView } from "@/components/CalendarView";
import { CardDialog } from "@/components/CardDialog";
import { Connectors } from "@/components/Connectors";
import { Dashboard } from "@/components/Dashboard";
import { NewCardDialog } from "@/components/NewCardDialog";
import type { Card } from "@/lib/api";

export function App() {
  const [columns, setColumns] = useState<string[]>([]);
  const [cards, setCards] = useState<Card[]>([]);
  const [view, setView] = useState("board");
  const [adding, setAdding] = useState<string | null>(null);
  const [selected, setSelected] = useState<number | null>(null);

  const load = useCallback(async () => {
    setColumns(await (await fetch("/api/columns")).json());
    setCards(await (await fetch("/api/cards")).json());
  }, []);
  useEffect(() => { void load(); }, [load]);

  // Poll the board and raise a browser notification when a card newly enters Wait-For-Approve or Failed.
  const seen = useRef<Map<number, string>>(new Map());
  useEffect(() => {
    const t = setInterval(async () => {
      const next: Card[] = await (await fetch("/api/cards")).json();
      for (const c of next) {
        const prev = seen.current.get(c.id);
        if (prev && prev !== c.column && (c.column === "Wait-For-Approve" || c.column === "Failed")
          && "Notification" in window && Notification.permission === "granted") {
          new Notification(c.column === "Failed" ? "Run failed" : "Ready for approval", { body: c.title });
        }
      }
      setCards(next);
    }, 5000);
    return () => clearInterval(t);
  }, []);
  useEffect(() => { seen.current = new Map(cards.map((c) => [c.id, c.column])); }, [cards]);

  const current = cards.find((c) => c.id === selected) ?? null;

  return (
    <TooltipProvider delayDuration={200}>
      <div className="flex h-screen flex-col gap-3 p-4">
        <header className="flex flex-wrap items-center gap-3">
          <h1 className="text-lg font-semibold tracking-tight">claude-board</h1>
          <Tabs value={view} onValueChange={setView} className="ml-4">
            <TabsList>
              <TabsTrigger value="board"><KanbanSquare /> Board</TabsTrigger>
              <TabsTrigger value="dashboard"><LayoutDashboard /> Dashboard</TabsTrigger>
              <TabsTrigger value="calendar"><CalendarDays /> Calendar</TabsTrigger>
              <TabsTrigger value="connectors"><Plug /> Connectors</TabsTrigger>
            </TabsList>
          </Tabs>
        </header>

        {view === "board" && <Board columns={columns} cards={cards} setCards={setCards} reload={load} onOpen={setSelected} onAdd={setAdding} />}
        {view === "dashboard" && <Dashboard columns={columns} onOpen={setSelected} tick={cards} />}
        {view === "calendar" && <CalendarView cards={cards} onOpen={setSelected} />}
        {view === "connectors" && <Connectors />}

        <NewCardDialog column={adding} onClose={() => setAdding(null)} onCreated={() => void load()} />
        <CardDialog card={current} onClose={() => setSelected(null)} onChange={() => void load()} />
        <Toaster richColors />
      </div>
    </TooltipProvider>
  );
}
