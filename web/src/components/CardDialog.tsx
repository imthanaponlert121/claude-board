import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { FolderOpen, Play, Square, Trash2, Check, X, MessageSquare, Copy, Terminal, Send } from "lucide-react";
import { LiveProgress, liveOf } from "./Progress";
import { ConnectorPicker, WorkModeSelect } from "./CardOptions";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { LogView } from "@/LogView";
import { FolderPicker } from "./FolderPicker";
import { History } from "./History";
import { MODELS, del, fmtTokens, patchJson, post, result, resumeCommand, type Card } from "@/lib/api";

/** Date-time in the user's zone for <input type="datetime-local">. */
const toLocalInput = (iso: string) => {
  if (!iso) return "";
  const d = new Date(iso);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
};

const field = "grid gap-1.5";

/** Card detail: prompt and run controls, settings, schedule and history. */
export function CardDialog({ card, onClose, onChange }: { card: Card | null; onClose: () => void; onChange: () => void }) {
  return (
    <Dialog open={!!card} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-3xl">
        {card && <Body key={card.id} card={card} onClose={onClose} onChange={onChange} />}
      </DialogContent>
    </Dialog>
  );
}

function Body({ card, onClose, onChange }: { card: Card; onClose: () => void; onChange: () => void }) {
  const [log, setLog] = useState("");
  const [status, setStatus] = useState("");
  const [picking, setPicking] = useState(false);
  const [asking, setAsking] = useState(false);
  const [note, setNote] = useState("");
  const [answer, setAnswer] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const es = useRef<EventSource | null>(null);
  const changed = useRef(onChange);
  changed.current = onChange;
  const pre = useRef<HTMLDivElement>(null);
  const running = status === "running";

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

  // Attach to the card's latest run, if any.
  useEffect(() => {
    let live = true;
    void fetch(`/api/cards/${card.id}/runs`).then((r) => r.json()).then((runs: { id: number }[]) => {
      const latest = runs[0];
      if (live && latest) watch(latest.id);
    });
    return () => { live = false; es.current?.close(); };
  }, [card.id, watch]);

  useEffect(() => { pre.current?.scrollTo(0, pre.current.scrollHeight); }, [log]);

  /** Runs a request; shows the error as a toast. Returns the data on success. */
  async function call(p: Promise<Response>) {
    const r = await result(await p);
    if (!r.ok) { toast.error(r.error); onChange(); return null; }
    return r.data;
  }
  async function startRun(p: Promise<Response>) {
    const j = await call(p);
    if (!j) return;
    onChange();
    watch(j.run);
  }
  async function decide(path: "approve-result" | "reject") {
    if (await call(post(`/api/cards/${card.id}/${path}`))) { toast.success(path === "reject" ? "Moved back to Todolist" : "Approved"); onChange(); }
  }
  async function save(patch: Partial<Card>) {
    await call(patchJson(`/api/cards/${card.id}`, patch));
    onChange();
  }
  async function reply() {
    const text = answer.trim();
    if (!text) return;
    setAnswer("");
    await startRun(post(`/api/cards/${card.id}/reply`, { text }));
  }
  async function copyResume() {
    try { await navigator.clipboard.writeText(resumeCommand(card)); toast.success("Command copied. Paste it in a terminal."); }
    catch { toast.error("Could not copy; select the command and copy it by hand."); }
  }
  async function schedule(patch: { schedule_time?: string; schedule_every_days?: number; schedule_date?: string; auto_run?: boolean }) {
    await call(patchJson(`/api/cards/${card.id}/schedule`, patch));
    onChange();
  }

  const num = (k: "token_limit" | "max_turns", label: string) => (
    <div className={field}>
      <Label>{label}</Label>
      <Input type="number" step="any" defaultValue={card[k]} key={`${k}-${card[k]}`}
        onBlur={(e) => { if (Number(e.target.value) !== card[k]) void save({ [k]: Number(e.target.value) }); }} />
    </div>
  );
  const weeks = card.schedule_every_days % 7 === 0;
  const every = weeks ? card.schedule_every_days / 7 : card.schedule_every_days;

  return (
    <>
      <DialogHeader>
        <DialogTitle className="flex items-center gap-2">
          <Input className="h-9 border-transparent text-lg font-semibold shadow-none focus-visible:border-input" defaultValue={card.title} key={card.title}
            onBlur={(e) => { if (e.target.value.trim() && e.target.value !== card.title) void save({ title: e.target.value }); }} />
          <Badge variant="outline">{card.column}</Badge>
          {status && <Badge variant={running ? "default" : "secondary"}>{status}</Badge>}
        </DialogTitle>
        <DialogDescription>Runs used {card.runs_used} / {card.run_cap} · token limit {fmtTokens(card.token_limit)}{card.run_tokens ? ` · last run used ${fmtTokens(card.run_tokens)}` : ""}</DialogDescription>
      </DialogHeader>

      <Tabs defaultValue="run">
        <TabsList>
          <TabsTrigger value="run">Run</TabsTrigger>
          <TabsTrigger value="settings">Settings</TabsTrigger>
          <TabsTrigger value="schedule">Schedule</TabsTrigger>
          <TabsTrigger value="history">History</TabsTrigger>
        </TabsList>

        <TabsContent value="run" className="space-y-3">
          {card.column === "Reviewing" && (
            <div className="grid gap-2 rounded-md border border-primary/40 bg-primary/5 p-3">
              <Button className="justify-self-start"
                onClick={() => void startRun(post(`/api/cards/${card.id}/approve`, { plan_text: (document.getElementById(`plan-${card.id}`) as HTMLTextAreaElement).value }))}>
                <Check /> Approve plan &amp; start Working
              </Button>
              <Label>Plan from Claude (edit before approving)</Label>
              <Textarea rows={8} id={`plan-${card.id}`} defaultValue={card.plan_text} key={`plan-${card.plan_text}`} />
            </div>
          )}
          <div className={field}>
            <Label>Prompt</Label>
            <Textarea rows={4} placeholder="Prompt for claude -p" defaultValue={card.prompt} key={`p-${card.prompt}`}
              onBlur={(e) => { if (e.target.value !== card.prompt) void save({ prompt: e.target.value }); }} />
          </div>
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => void startRun(post(`/api/cards/${card.id}/run`))} disabled={running || card.needs_input}><Play /> {card.column === "Reviewing" ? "Plan again" : "Run (plan first)"}</Button>
            <Button variant="outline" disabled={!running} onClick={() => void call(post(`/api/cards/${card.id}/stop`))}><Square /> Stop</Button>
            {card.column === "Wait-For-Approve" && <>
              <Button variant="secondary" onClick={() => void decide("approve-result")}><Check /> Approve</Button>
              <Button variant="secondary" onClick={() => setAsking(true)}><MessageSquare /> Request changes</Button>
              <Button variant="secondary" onClick={() => void decide("reject")}><X /> Reject</Button>
            </>}
            <Button variant="ghost" className="ml-auto text-destructive hover:text-destructive" disabled={running} onClick={() => setConfirmDelete(true)}><Trash2 /> Delete</Button>
          </div>
          <div className="grid gap-1.5 rounded-md border p-3">
            <Label className="flex items-center gap-1.5"><Terminal className="size-3.5" /> Continue in Claude Code</Label>
            {card.session_id ? <>
              <div className="flex items-center gap-2">
                <code className="min-w-0 flex-1 select-all overflow-x-auto whitespace-nowrap rounded bg-muted px-2 py-1.5 text-xs">{resumeCommand(card)}</code>
                <Button size="sm" variant="outline" onClick={() => void copyResume()}><Copy /> Copy command</Button>
              </div>
              <p className="text-xs text-muted-foreground">Paste it in a terminal to pick up this card&apos;s latest session where it stopped. Stop the card here first so two sessions do not edit at once.</p>
            </> : <p className="text-xs text-muted-foreground">Available after the first run starts (the session id is saved then).</p>}
          </div>
          {card.run_status === "running" && <div className="rounded-md border p-3"><LiveProgress run={liveOf(card)} /></div>}
          {card.needs_input && (
            <div className="grid gap-2 rounded-md border border-destructive/50 bg-destructive/5 p-3">
              <Label>Claude needs your input</Label>
              <p className="whitespace-pre-wrap text-sm">{card.needs_input_text}</p>
              <Textarea rows={3} value={answer} onChange={(e) => setAnswer(e.target.value)} placeholder="Your answer. It resumes the same session." />
              <Button className="justify-self-start" disabled={!answer.trim() || running} onClick={() => void reply()}><Send /> Send reply</Button>
            </div>
          )}
          <LogView log={log} pre={pre} />
        </TabsContent>

        <TabsContent value="settings" className="space-y-3">
          <div className={field}>
            <Label>Folder</Label>
            <div className="flex gap-2">
              <Input defaultValue={card.directory} key={`d-${card.directory}`} placeholder="/path/to/project"
                onBlur={(e) => { if (e.target.value !== card.directory) void save({ directory: e.target.value }); }} />
              <Button variant="outline" onClick={() => setPicking(true)}><FolderOpen /> Browse</Button>
            </div>
          </div>
          <div className={field}>
            <Label>Model</Label>
            <Select value={card.model || "default"} onValueChange={(v) => void save({ model: v === "default" ? "" : v })}>
              <SelectTrigger className="w-64"><SelectValue /></SelectTrigger>
              <SelectContent>
                {!MODELS.some(([v]) => v === card.model) && <SelectItem value={card.model}>{card.model}</SelectItem>}
                {MODELS.map(([v, l]) => <SelectItem key={v || "default"} value={v || "default"}>{l}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <WorkModeSelect value={card.work_mode} onChange={(v) => void save({ work_mode: v })} />
          <ConnectorPicker value={card.connectors} onChange={(v) => void save({ connectors: v })} />
          <div className={field}>
            <Label>Auto-run at</Label>
            <div className="flex gap-2">
              <Input type="datetime-local" className="w-64" value={toLocalInput(card.auto_run_at)}
                onChange={(e) => void save({ auto_run_at: e.target.value ? new Date(e.target.value).toISOString() : "" })} />
              {card.auto_run_at && <Button variant="outline" onClick={() => void save({ auto_run_at: "" })}>Clear</Button>}
            </div>
            <p className="text-xs text-muted-foreground">Only used while the card is in Send-To-Claude. Starts the plan run at this time; you still approve the plan. Set when the card enters Send-To-Claude (default delay is in Settings).</p>
          </div>
          <Collapsible>
            <CollapsibleTrigger asChild><Button variant="link" className="px-0">Safety limits (defaults are fine)</Button></CollapsibleTrigger>
            <CollapsibleContent className="grid grid-cols-3 gap-3 pt-2">
              {num("token_limit", "Token limit")}
              <div className={field}>
                <Label>Max time (min)</Label>
                <Input type="number" defaultValue={Math.round(card.timeout_sec / 60)} key={`t-${card.timeout_sec}`}
                  onBlur={(e) => { const v = Math.round(Number(e.target.value) * 60); if (v !== card.timeout_sec) void save({ timeout_sec: v }); }} />
              </div>
              {num("max_turns", "Max turns")}
            </CollapsibleContent>
          </Collapsible>
        </TabsContent>

        <TabsContent value="schedule" className="space-y-3">
          <div className="flex flex-wrap items-end gap-3">
            <div className={field}>
              <Label>Repeat every</Label>
              <div className="flex gap-2">
                <Input type="number" min={1} max={365} className="w-20" defaultValue={every} key={`ev-${card.schedule_every_days}`}
                  onBlur={(e) => void schedule({ schedule_every_days: Math.max(1, Math.round(Number(e.target.value))) * (weeks ? 7 : 1) })} />
                <Select value={weeks ? "weeks" : "days"} onValueChange={(v) => void schedule({ schedule_every_days: every * (v === "weeks" ? 7 : 1) })}>
                  <SelectTrigger className="w-28"><SelectValue /></SelectTrigger>
                  <SelectContent><SelectItem value="days">days</SelectItem><SelectItem value="weeks">weeks</SelectItem></SelectContent>
                </Select>
              </div>
            </div>
            <div className={field}>
              <Label>At</Label>
              <Input type="time" value={card.schedule_time} onChange={(e) => void schedule({ schedule_time: e.target.value })} />
            </div>
            <div className={field}>
              <Label>Next run</Label>
              <Input type="date" value={card.schedule_date} disabled={!card.schedule_time}
                onChange={(e) => e.target.value && void schedule({ schedule_date: e.target.value })} />
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Checkbox id="auto" checked={!!card.auto_run} disabled={!card.schedule_time} onCheckedChange={(c) => void schedule({ auto_run: c === true })} />
            <Label htmlFor="auto">Auto-run: each clone starts its plan run by itself, up to the daily cap</Label>
          </div>
          {card.schedule_time && <Button variant="outline" size="sm" onClick={() => void schedule({ schedule_time: "" })}>Turn schedule off</Button>}
        </TabsContent>

        <TabsContent value="history"><History cardId={card.id} refresh={`${status}-${card.column}`} /></TabsContent>
      </Tabs>

      <FolderPicker open={picking} start={card.directory} onClose={() => setPicking(false)} onPick={(p) => { setPicking(false); void save({ directory: p }); }} />

      <Dialog open={asking} onOpenChange={setAsking}>
        <DialogContent>
          <DialogHeader><DialogTitle>Request changes</DialogTitle><DialogDescription>Claude gets this note and works again (uses a run).</DialogDescription></DialogHeader>
          <Textarea rows={4} autoFocus value={note} onChange={(e) => setNote(e.target.value)} placeholder="What should change?" />
          <DialogFooter>
            <Button variant="outline" onClick={() => setAsking(false)}>Cancel</Button>
            <Button disabled={!note.trim()} onClick={() => { setAsking(false); void startRun(post(`/api/cards/${card.id}/request-changes`, { note })); setNote(""); }}>Send</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog open={confirmDelete} onOpenChange={setConfirmDelete}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete "{card.title}"?</AlertDialogTitle>
            <AlertDialogDescription>The card and its run history are removed. This cannot be undone.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={() => void (async () => { if (await call(del(`/api/cards/${card.id}`))) { onChange(); onClose(); } })()}>Delete</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
