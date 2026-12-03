import { useEffect, useState } from "react";
import { Check, Plug } from "lucide-react";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cn } from "@/lib/utils";
import { WORK_MODES, type Connector } from "@/lib/api";

/** Work mode select: Plan (read-only), Manual (asks first) or Auto (edits freely). */
export function WorkModeSelect({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const hint = WORK_MODES.find((m) => m.id === value)?.hint;
  return (
    <div className="grid gap-1.5">
      <Label>Work mode</Label>
      <Select value={value} onValueChange={onChange}>
        <SelectTrigger className="w-64"><SelectValue /></SelectTrigger>
        <SelectContent>{WORK_MODES.map((m) => <SelectItem key={m.id} value={m.id}>{m.label}</SelectItem>)}</SelectContent>
      </Select>
      {hint && <p className="text-xs text-muted-foreground">{hint} Planning always runs read-only first.</p>}
    </div>
  );
}

/** Multi-select of the MCP connectors `claude mcp list` reports. Only the ticked ones are loaded for the card's runs. */
export function ConnectorPicker({ value, onChange }: { value: string[]; onChange: (v: string[]) => void }) {
  const [list, setList] = useState<Connector[] | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    void fetch("/api/connectors").then(async (r) => { if (!r.ok) throw new Error(); setList(await r.json()); }).catch(() => setFailed(true));
  }, []);
  const toggle = (n: string) => onChange(value.includes(n) ? value.filter((x) => x !== n) : [...value, n]);
  return (
    <div className="grid gap-1.5">
      <Label className="flex items-center gap-1.5"><Plug className="size-3.5" /> Connectors</Label>
      {failed && <p className="text-xs text-destructive">Could not read connectors (`claude mcp list` failed).</p>}
      {!list && !failed && <p className="text-xs text-muted-foreground">Loading…</p>}
      {list && list.length === 0 && <p className="text-xs text-muted-foreground">No connectors configured.</p>}
      <div className="flex flex-wrap gap-1.5">
        {list?.map((c) => {
          const on = value.includes(c.name);
          return (
            <button type="button" key={c.name} aria-pressed={on} onClick={() => toggle(c.name)} title={`${c.target} (${c.status})`}
              className={cn("flex items-center gap-1 rounded-md border px-2 py-1 text-xs transition-colors hover:bg-accent", on && "border-primary bg-accent", !c.connected && "opacity-60")}>
              {on && <Check className="size-3" />}{c.name}
            </button>
          );
        })}
      </div>
      <p className="text-xs text-muted-foreground">Only ticked connectors are available to this card. None ticked means no connectors.</p>
    </div>
  );
}
