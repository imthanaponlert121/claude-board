import { describe, expect, it } from "vitest";
import { join } from "node:path";
import { createApp } from "../server/app.js";
import { openDb } from "../server/db.js";
import { listConnectors, parseConnectors } from "../server/insights.js";

const post = (body: unknown) => ({ method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
const patch = (body: unknown) => ({ method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

describe("dashboard, calendar, connectors", () => {
  it("dashboard counts cards per column", async () => {
    const app = createApp(openDb(":memory:"));
    await app.request("/api/cards", post({ title: "A" }));
    const d = await (await app.request("/api/dashboard")).json();
    expect(d.counts).toEqual({ Todolist: 1 });
    expect(d.total).toBe(1);
    expect(d.days).toHaveLength(14);
  });

  it("calendar expands a recurring card and the feed carries its RRULE", async () => {
    const app = createApp(openDb(":memory:"));
    const c = await (await app.request("/api/cards", post({ title: "Daily report" }))).json();
    await app.request(`/api/cards/${c.id}/schedule`, patch({ schedule_time: "09:00", schedule_date: "2030-01-01", schedule_every_days: 7 }));
    const ev = await (await app.request("/api/calendar?from=2030-01-01&to=2030-01-31")).json();
    expect(ev.map((e: { date: string }) => e.date)).toEqual(["2030-01-01", "2030-01-08", "2030-01-15", "2030-01-22", "2030-01-29"]);
    const ics = await (await app.request("/api/calendar.ics")).text();
    expect(ics).toContain("RRULE:FREQ=WEEKLY;INTERVAL=1");
    expect(ics).toContain("DTSTART:20300101T090000");
    expect((await app.request("/api/calendar?from=x&to=y")).status).toBe(400);
  });

  it("parses claude mcp list output", async () => {
    const list = parseConnectors("Checking MCP server health…\n\nclaude.ai Docs: https://x.test/mcp - ✔ Connected\nlocal: npx foo - ✗ Failed to connect");
    expect(list).toEqual([
      { name: "claude.ai Docs", target: "https://x.test/mcp", status: "Connected", connected: true },
      { name: "local", target: "npx foo", status: "Failed to connect", connected: false },
    ]);
    expect(await listConnectors(join(__dirname, "fake-claude.mjs"), 0)).toHaveLength(2);
  });
});
