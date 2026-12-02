import { useCallback, useEffect, useRef, useState } from "react";
import { LogView } from "./LogView";

type Card = {
  id: number; title: string; prompt: string; column: string;
  directory: string; model: string; max_budget_usd: number; max_turns: number; timeout_sec: number;
  plan_text: string; run_cap: number; runs_used: number;
};
const patchJson = (url: string, body: unknown) =>
  fetch(url, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

const MODELS: [string, string][] = [
  ["", "Default"], ["opus", "Opus (latest)"], ["sonnet", "Sonnet (latest)"], ["haiku", "Haiku (latest)"],
  ["claude-fable-5-2", "Fable 5.2"], ["claude-opus-5-5", "Opus 5.5"], ["claude-sonnet-5-5", "Sonnet 5.5"], ["claude-haiku-5-5", "Haiku 5.5"],
];

const AUTOMATED = ["Planning", "Working", "Checking"];

const post = (url: string, body?: unknown) =>
  fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined });

/** Lists server-side folders; click to enter, "Select" to choose the current one. */
function FolderPicker({ start, onPick, onClose }: { start: string; onPick: (p: string) => void; onClose: () => void }) {
  const [dir, setDir] = useState<{ path: string; parent: string | null; dirs: string[] } | null>(null);
  const [err, setErr] = useState("");
  const go = useCallback(async (path?: string) => {
    const r = await fetch(`/api/fs/dirs${path ? `?path=${encodeURIComponent(path)}` : ""}`);
    const j = await r.json();
    if (!r.ok) return setErr(j.error);
    setErr(""); setDir(j);
  }, []);
  useEffect(() => { void go(start || undefined); }, [go, start]);
  const join = (a: string, b: string) => (a.endsWith("/") ? a + b : `${a}/${b}`);
  return (
    <div style={{ border: "1px solid #999", background: "#fff", padding: 6, margin: "4px 0", maxHeight: 220, overflow: "auto" }}>
      <div><code>{dir?.path}</code></div>
      {err && <div style={{ color: "#b00" }}>{err}</div>}
      <button onClick={() => dir && onPick(dir.path)} disabled={!dir}>Select this folder</button>{" "}
      <button onClick={onClose}>Cancel</button>
      <ul style={{ listStyle: "none", padding: 0, margin: "4px 0 0" }}>
        {dir?.parent && <li><a href="#" onClick={(e) => { e.preventDefault(); void go(dir.parent!); }}>..</a></li>}
        {dir?.dirs.map((d) => <li key={d}><a href="#" onClick={(e) => { e.preventDefault(); void go(join(dir.path, d)); }}>{d}/</a></li>)}
      </ul>
    </div>
  );
}

/** Detail panel: Run / Stop and a live log fed by the SSE stream. */
function RunPanel({ card, onChange }: { card: Card; onChange: () => void }) {
  const [log, setLog] = useState("");
  const [status, setStatus] = useState("");
  const [err, setErr] = useState("");
  const [picking, setPicking] = useState(false);
  const es = useRef<EventSource | null>(null);
  const changed = useRef(onChange);
  changed.current = onChange;
  const pre = useRef<HTMLDivElement>(null);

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
      changed.current();
    });
  }, []);

  // Switching cards: close the old stream and attach to the card's latest run, if any.
  useEffect(() => {
    setLog(""); setStatus(""); setErr(""); setPicking(false);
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
  async function approve(plan: string) {
    setErr("");
    const r = await post(`/api/cards/${card.id}/approve`, { plan_text: plan });
    const j = await r.json();
    if (!r.ok) { setErr(j.error); onChange(); return; }
    onChange();
    watch(j.run);
  }
  async function decide(path: "approve-result" | "reject") {
    const r = await post(`/api/cards/${card.id}/${path}`);
    if (!r.ok) setErr((await r.json()).error);
    onChange();
  }
  async function requestChanges() {
    const note = window.prompt("What should change?");
    if (!note?.trim()) return;
    setErr("");
    const r = await post(`/api/cards/${card.id}/request-changes`, { note });
    const j = await r.json();
    if (!r.ok) { setErr(j.error); return; }
    onChange();
    watch(j.run);
  }
  async function stop() {
    const r = await post(`/api/cards/${card.id}/stop`);
    if (!r.ok) setErr((await r.json()).error);
  }

  async function save(patch: Partial<Card>) {
    const { title, prompt, ...settings } = patch as Partial<Card>;
    if (title !== undefined || prompt !== undefined) await patchJson(`/api/cards/${card.id}`, { title, prompt });
    if (Object.keys(settings).length) {
      const r = await patchJson(`/api/cards/${card.id}/settings`, settings);
      if (!r.ok) setErr((await r.json()).error);
    }
    onChange();
  }
  const num = (k: "max_budget_usd" | "max_turns" | "timeout_sec", label: string) => (
    <label key={k} style={{ marginRight: 8 }}>{label}{" "}
      <input type="number" step="any" defaultValue={card[k]} key={`${card.id}-${k}-${card[k]}`} style={{ width: 70 }}
        onBlur={(e) => { if (Number(e.target.value) !== card[k]) void save({ [k]: Number(e.target.value) }); }} />
    </label>
  );
  const mins = () => (
    <label style={{ marginRight: 8 }}>Max time (min){" "}
      <input type="number" defaultValue={Math.round(card.timeout_sec / 60)} key={`${card.id}-t-${card.timeout_sec}`} style={{ width: 60 }}
        onBlur={(e) => { const v = Math.round(Number(e.target.value) * 60); if (v !== card.timeout_sec) void save({ timeout_sec: v }); }} />
    </label>
  );
  const txt = (k: "directory" | "model", label: string, w: number) => (
    <label key={k} style={{ marginRight: 8 }}>{label}{" "}
      <input defaultValue={card[k]} key={`${card.id}-${k}-${card[k]}`} style={{ width: w }}
        onBlur={(e) => { if (e.target.value !== card[k]) void save({ [k]: e.target.value }); }} />
    </label>
  );

  return (
    <div style={{ marginTop: 12, padding: 8, border: "1px solid #ccc", borderRadius: 6 }}>
      <strong>{card.title}</strong> <small>{status}</small>
      <div style={{ margin: "6px 0" }}>
        <textarea defaultValue={card.prompt} key={`${card.id}-p-${card.prompt}`} rows={3} placeholder="Prompt for claude -p"
          style={{ width: "100%", boxSizing: "border-box" }}
          onBlur={(e) => { if (e.target.value !== card.prompt) void save({ prompt: e.target.value }); }} />
        {txt("directory", "Folder", 220)}
        <button onClick={() => setPicking((v) => !v)}>Browse…</button>{" "}
        {picking && <FolderPicker start={card.directory} onClose={() => setPicking(false)}
          onPick={(p) => { setPicking(false); void save({ directory: p }); }} />}
        <label style={{ marginRight: 8 }}>Model{" "}
          <select value={card.model} onChange={(e) => void save({ model: e.target.value })}>
            {!MODELS.some(([v]) => v === card.model) && <option value={card.model}>{card.model}</option>}
            {MODELS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </label>
        <details style={{ margin: "6px 0" }}>
          <summary>Safety limits (defaults are fine)</summary>
          {num("max_budget_usd", "Cost cap $")}{mins()}{num("max_turns", "Max turns")}
        </details>
      </div>
      <div style={{ margin: "6px 0" }}>
        <button onClick={() => void run()} disabled={status === "running"}>Run</button>{" "}
        <button onClick={() => void stop()} disabled={status !== "running"}>Stop</button>
        {card.column === "Wait-For-Approve" && <>
          {" "}<button onClick={() => void decide("approve-result")}>Approve</button>{" "}
          <button onClick={() => void requestChanges()}>Request changes</button>{" "}
          <button onClick={() => void decide("reject")}>Reject</button>
        </>}
        {err && <span style={{ color: "#b00", marginLeft: 8 }}>{err}</span>}
      </div>
      {card.column === "Reviewing" && (
        <div style={{ margin: "6px 0" }}>
          <textarea defaultValue={card.plan_text} key={`${card.id}-plan-${card.plan_text}`} rows={8} id={`plan-${card.id}`}
            placeholder="Plan from Claude (edit before approving)" style={{ width: "100%", boxSizing: "border-box" }} />
          <button onClick={() => void approve((document.getElementById(`plan-${card.id}`) as HTMLTextAreaElement).value)}>
            Approve plan &amp; start Working
          </button>
        </div>
      )}
      <LogView log={log} pre={pre} />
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
