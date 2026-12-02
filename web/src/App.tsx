import { useCallback, useEffect, useState } from "react";

type Card = { id: number; title: string; prompt: string; column: string };

const AUTOMATED = ["Planning", "Working", "Checking"];

export function App() {
  const [columns, setColumns] = useState<string[]>([]);
  const [cards, setCards] = useState<Card[]>([]);
  const [title, setTitle] = useState("");

  const load = useCallback(async () => {
    setColumns(await (await fetch("/api/columns")).json());
    setCards(await (await fetch("/api/cards")).json());
  }, []);
  useEffect(() => { void load(); }, [load]);

  async function add() {
    if (!title.trim()) return;
    await fetch("/api/cards", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ title }),
    });
    setTitle("");
    await load();
  }

  async function drop(id: number, column: string) {
    if (AUTOMATED.includes(column)) return;
    setCards((cs) => cs.map((c) => (c.id === id ? { ...c, column } : c)));
    await fetch(`/api/cards/${id}/move`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ column }),
    });
    await load();
  }

  return (
    <div style={{ fontFamily: "system-ui", padding: 12 }}>
      <h1>claude-board</h1>
      <form onSubmit={(e) => { e.preventDefault(); void add(); }}>
        <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="New card title" />
        <button>Add</button>
      </form>
      <div style={{ display: "flex", gap: 8, overflowX: "auto", marginTop: 12 }}>
        {columns.map((col) => (
          <div
            key={col}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => void drop(Number(e.dataTransfer.getData("text/plain")), col)}
            style={{ minWidth: 160, minHeight: 300, background: "#f2f2f2", padding: 8, borderRadius: 6,
                     opacity: AUTOMATED.includes(col) ? 0.7 : 1 }}
          >
            <strong>{col}</strong>
            {cards.filter((c) => c.column === col).map((c) => (
              <div
                key={c.id}
                draggable
                onDragStart={(e) => e.dataTransfer.setData("text/plain", String(c.id))}
                style={{ background: "#fff", margin: "6px 0", padding: 6, borderRadius: 4, cursor: "grab" }}
              >
                {c.title}
              </div>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}
