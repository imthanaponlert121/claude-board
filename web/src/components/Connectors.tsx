import { useCallback, useEffect, useState } from "react";
import { Plug, RefreshCw } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

type Connector = { name: string; target: string; status: string; connected: boolean };

/** MCP servers and claude.ai connectors that `claude` on this machine can use (from `claude mcp list`). */
export function Connectors() {
  const [list, setList] = useState<Connector[] | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true); setError("");
    const r = await fetch("/api/connectors");
    if (r.ok) setList(await r.json()); else setError((await r.json().catch(() => ({}))).error ?? `HTTP ${r.status}`);
    setLoading(false);
  }, []);
  useEffect(() => { void load(); }, [load]);

  const web = list?.filter((c) => c.name.startsWith("claude.ai ")) ?? [];
  const local = list?.filter((c) => !c.name.startsWith("claude.ai ")) ?? [];
  const group = (title: string, hint: string, items: Connector[]) => (
    <Card>
      <CardHeader><CardTitle>{title}</CardTitle><CardDescription>{hint}</CardDescription></CardHeader>
      <CardContent className="grid gap-2">
        {items.length === 0 && <p className="text-sm text-muted-foreground">None.</p>}
        {items.map((c) => (
          <div key={c.name} className="flex items-center gap-3 rounded-md border p-3">
            <Plug className="size-4 shrink-0 text-muted-foreground" />
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium">{c.name.replace(/^claude\.ai /, "")}</p>
              <p className="truncate text-xs text-muted-foreground">{c.target}</p>
            </div>
            <Badge variant={c.connected ? "secondary" : "destructive"}>{c.status}</Badge>
          </div>
        ))}
      </CardContent>
    </Card>
  );

  return (
    <div className="grid min-h-0 flex-1 content-start gap-4 overflow-y-auto">
      <div className="flex items-center gap-3">
        <p className="text-sm text-muted-foreground">Everything Claude can reach when it runs a card. Add or remove connectors in Claude itself.</p>
        <Button className="ml-auto" variant="outline" disabled={loading} onClick={() => void load()}><RefreshCw className={loading ? "animate-spin" : ""} /> Refresh</Button>
      </div>
      {error && <p className="text-sm text-destructive">{error}</p>}
      {!list && !error && <p className="text-sm text-muted-foreground">Checking each connector… this can take a few seconds.</p>}
      {list && <div className="grid gap-4 lg:grid-cols-2">{group("claude.ai connectors", "From your Claude account", web)}{group("MCP servers", "Configured for Claude Code on this machine", local)}</div>}
    </div>
  );
}
