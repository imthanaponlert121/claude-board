import { useCallback, useEffect, useState } from "react";
import { ChevronLeft, Folder } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ScrollArea } from "@/components/ui/scroll-area";

type Listing = { path: string; parent: string | null; dirs: string[] };

/** Browse server-side folders; click to enter, "Select" to choose the current one. */
export function FolderPicker({ open, start, onPick, onClose }: { open: boolean; start: string; onPick: (p: string) => void; onClose: () => void }) {
  const [dir, setDir] = useState<Listing | null>(null);
  const [err, setErr] = useState("");
  const go = useCallback(async (path?: string) => {
    const r = await fetch(`/api/fs/dirs${path ? `?path=${encodeURIComponent(path)}` : ""}`);
    const j = await r.json();
    if (!r.ok) return setErr(j.error);
    setErr(""); setDir(j);
  }, []);
  useEffect(() => { if (open) void go(start || undefined); }, [open, go, start]);
  const join = (a: string, b: string) => (a.endsWith("/") ? a + b : `${a}/${b}`);
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader><DialogTitle>Choose a folder</DialogTitle></DialogHeader>
        <code className="rounded bg-muted px-2 py-1 text-xs break-all">{dir?.path}</code>
        {err && <p className="text-sm text-destructive">{err}</p>}
        <ScrollArea className="h-64 rounded-md border">
          <ul className="p-1">
            {dir?.parent && (
              <li><Button variant="ghost" size="sm" className="w-full justify-start" onClick={() => void go(dir.parent!)}><ChevronLeft /> ..</Button></li>
            )}
            {dir?.dirs.map((d) => (
              <li key={d}><Button variant="ghost" size="sm" className="w-full justify-start" onClick={() => void go(join(dir.path, d))}><Folder /> {d}</Button></li>
            ))}
          </ul>
        </ScrollArea>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button disabled={!dir} onClick={() => dir && onPick(dir.path)}>Select this folder</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
