import { useEffect, useState } from "react";
import { Monitor, Moon, Settings, Sun } from "lucide-react";
import { useTheme } from "next-themes";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { getJson, patchJson, result, type AppSettings } from "@/lib/api";

const NEXT: Record<string, string> = { system: "light", light: "dark", dark: "system" };

/** Cycles system -> light -> dark. next-themes saves the choice in localStorage and sets the .dark class on <html>. */
export function ThemeToggle() {
  const { theme = "system", setTheme } = useTheme();
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  const Icon = !mounted || theme === "system" ? Monitor : theme === "dark" ? Moon : Sun;
  const label = `Theme: ${mounted ? theme : "system"} (click for ${NEXT[mounted ? theme : "system"]})`;
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button size="icon" variant="ghost" aria-label={label} onClick={() => setTheme(NEXT[theme] ?? "system")}><Icon /></Button>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

/** Board-wide settings: how long a Send-To-Claude card waits before its plan run starts, and the token-to-cap rate. */
export function SettingsButton() {
  const [open, setOpen] = useState(false);
  const [s, setS] = useState<AppSettings | null>(null);
  useEffect(() => { if (open) void getJson<AppSettings>("/api/settings").then(setS); }, [open]);

  async function save() {
    if (!s) return;
    const r = await result(await patchJson("/api/settings", s));
    if (!r.ok) return void toast.error(r.error);
    toast.success("Settings saved");
    setOpen(false);
  }
  return (
    <>
      <Tooltip>
        <TooltipTrigger asChild><Button size="icon" variant="ghost" aria-label="Settings" onClick={() => setOpen(true)}><Settings /></Button></TooltipTrigger>
        <TooltipContent>Settings</TooltipContent>
      </Tooltip>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>Settings</DialogTitle><DialogDescription>These apply to the whole board.</DialogDescription></DialogHeader>
          {s && (
            <div className="grid gap-4">
              <div className="grid gap-1.5">
                <Label htmlFor="delay">Auto-run delay (minutes)</Label>
                <Input id="delay" type="number" min={0} value={s.auto_run_delay_minutes} onChange={(e) => setS({ ...s, auto_run_delay_minutes: Number(e.target.value) })} />
                <p className="text-xs text-muted-foreground">A card moved to Send-To-Claude starts its plan run after this long. It then waits in Reviewing for your approval. 0 turns auto-run off. Each card can override the time.</p>
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="rate">Token-to-cap rate (tokens per unit of spend cap)</Label>
                <Input id="rate" type="number" min={1000} step={1000} value={s.tokens_per_usd} onChange={(e) => setS({ ...s, tokens_per_usd: Number(e.target.value) })} />
                <p className="text-xs text-muted-foreground">The claude CLI can only stop a run by spend, not by tokens. A card&apos;s token limit is turned into that spend cap with this rate. Lower it for a stricter cap.</p>
              </div>
            </div>
          )}
          <DialogFooter><Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button><Button onClick={() => void save()} disabled={!s}>Save</Button></DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
