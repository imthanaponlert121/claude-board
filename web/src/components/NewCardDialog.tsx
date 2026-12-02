import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { getJson, post, result, type Template } from "@/lib/api";

/** Adds a card straight into a column; each template says what it is for and what it is allowed to do. */
export function NewCardDialog({ column, onClose, onCreated }: { column: string | null; onClose: () => void; onCreated: () => void }) {
  const [templates, setTemplates] = useState<Template[]>([]);
  const [template, setTemplate] = useState<string>("");
  const [title, setTitle] = useState("");
  const [prompt, setPrompt] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => { void getJson<Template[]>("/api/templates").then(setTemplates); }, []);
  useEffect(() => { if (column) { setTitle(""); setPrompt(""); setTemplate(""); } }, [column]);

  async function create() {
    if (!column || !title.trim()) return;
    setBusy(true);
    if ("Notification" in window && Notification.permission === "default") void Notification.requestPermission();
    const made = await result(await post("/api/cards", { title, prompt, ...(template ? { template } : {}) }));
    if (!made.ok) { setBusy(false); toast.error(made.error); return; }
    if (column !== "Todolist") {
      const moved = await result(await post(`/api/cards/${made.data.id}/move`, { column }));
      if (!moved.ok) toast.error(moved.error);
    }
    setBusy(false);
    onCreated();
    onClose();
  }

  return (
    <Dialog open={!!column} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>New card in {column}</DialogTitle>
          <DialogDescription>Pick the kind of work first. It sets the limits Claude must stay inside; you can change them later in the card.</DialogDescription>
        </DialogHeader>
        <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); void create(); }}>
          <div className="grid gap-2 sm:grid-cols-3">
            {templates.map((t) => (
              <button type="button" key={t.id} onClick={() => setTemplate(template === t.id ? "" : t.id)}
                className={cn("flex flex-col gap-1.5 rounded-lg border p-3 text-left text-sm transition-colors hover:bg-accent",
                  template === t.id && "border-primary bg-accent ring-2 ring-primary/30")}>
                <span className="font-medium">{t.name}</span>
                <span className="text-xs font-medium text-muted-foreground">{t.tagline}</span>
                <span className="text-xs text-muted-foreground">{t.description}</span>
                <ul className="mt-1 list-disc pl-4 text-xs text-muted-foreground">{t.examples.map((x) => <li key={x}>{x}</li>)}</ul>
              </button>
            ))}
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="new-title">Title</Label>
            <Input id="new-title" autoFocus value={title} onChange={(e) => setTitle(e.target.value)} placeholder="What should Claude do?" />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="new-prompt">Prompt (optional)</Label>
            <Textarea id="new-prompt" rows={4} value={prompt} onChange={(e) => setPrompt(e.target.value)} placeholder="Details, files to look at, what done looks like" />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
            <Button type="submit" disabled={!title.trim() || busy}>Add card</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
