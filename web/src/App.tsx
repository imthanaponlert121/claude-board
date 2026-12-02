import { useCallback, useEffect, useRef, useState } from "react";

type Card = { id: number; title: string; prompt: string; column: string };

const AUTOMATED = ["Planning", "Working", "Checking"];

const post = (url: string, body?: unknown) =>
  fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined });

/** Detail panel: Run / Stop and a live log fed by the SSE stream. */
function RunPanel({ card, onChange }: { card: Card; onChange: () => void }) {
  const [log, setLog] = useState("");
  const [status, setStatus] = useState("");
  const [err, setErr] = useState("");
  const es = useRef<EventSource | null>(null);
  const pre = useRef<HTMLPreElement>(null);

  const watch = useCallback((runId: number) => {
    es.current?.close();
    setLog("");
    setStatus("running");
    const src = new EventSource(`/api/runs/${runId}/stream`);
    es.current = src;
    src.addEventListener("log", (e) => setLog((l) => l + JSON.parse((e as MessageEvent).data).text));
    src.addEventListener("end", (e) => {
      setStatus(JSON.parse((e as MessageEvent).data).status);
      src.close();
      onChange();
    });
  }, [onChange]);

  // Switching cards: close the old stream and attach to the card's latest run, if any.
  useEffect(() => {
    setLog(""); setStatus(""); setErr("");
    let live = true;
    void fetch(`/api/cards/${card.id}/runs`).then((r) => r.json()).then((runs: { id: number }[]) => {
      const latest = runs[0];
      if (live && latest) watch(latest.id);
    });
    return () => { live = false; es.current?.close(); };
  }, [card.id, watch]);

  useEffect(() => { pre.current?.scrollTo(0, pre.current.scrollHeight); }, [log]);

  async function run() {
    setErr("");
    const r = await post(`/api/cards/${card.id}/run`);
    const j = await r.json();
    if (!r.ok) return setErr(j.error);
    onChange();
    watch(j.run);
  }
  async function stop() {
    const r = await post(`/api/cards/${card.id}/stop`);
    if (!r.ok) setErr((await r.json()).error);
  }

  return (
    <div style={{ marginTop: 12, padding: 8, border: "1px solid #ccc", borderRadius: 6 }}>
      <strong>{card.title}</strong> <small>{status}</small>
      <div style={{ margin: "6px 0" }}>
        <button onClick={() => void run()} disabled={status === "running"}>Run</button>{" "}
        <button onClick={() => void stop()} disabled={status !== "running"}>Stop</button>
        {err && <span style={{ color: "#b00", marginLeft: 8 }}>{err}</span>}
      </div>
      <pre ref={pre} style={{ background: "#111", color: "#ddd", padding: 8, height: 220, overflow: "auto", whiteSpace: "pre-wrap", margin: 0 }}>{log}</pre>
    </div>
  );
}

export function App() {
  const [columns, setColumns] = useState<string[]>([]);
  const [cards, setCards] = useState<Card[]>([]);
  const [title, setTitle] = useState("");
  const [prompt, setPrompt] = useState("");
  const [selected, setSelected] = useState<number | null>(null);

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
      body: JSON.stringify({ title, prompt }),
    });
    setTitle("");
    setPrompt("");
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
        <input value={prompt} onChange={(e) => setPrompt(e.target.value)} placeholder="Prompt" style={{ margin: "0 4px" }} />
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
                onClick={() => setSelected(c.id)}
                style={{ background: "#fff", outline: selected === c.id ? "2px solid #36f" : "none", margin: "6px 0", padding: 6, borderRadius: 4, cursor: "grab" }}
              >
                {c.title}
              </div>
            ))}
          </div>
        ))}
      </div>
      {cards.find((c) => c.id === selected) && <RunPanel card={cards.find((c) => c.id === selected)!} onChange={() => void load()} />}
    </div>
  );
}
