import { describe, expect, it } from "vitest";
import { mkdtempSync, readFileSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApp } from "../server/app.js";
import { openDb } from "../server/db.js";
import { buildArgs, spawnClaude } from "../server/claude.js";
import type { CardSettings } from "../server/settings.js";

const FAKE = join(__dirname, "fake-claude.mjs");
const base: CardSettings = {
  directory: "", model: "", max_budget_usd: 1, max_turns: 20, timeout_sec: 30,
  work_mode: "manual", allowed_tools: "", disallowed_tools: "", mcp_config: "", extra_args: "",
};
const req = (method: string, body: unknown) => ({ method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

describe("S3 per-card settings", () => {
  it("S3 always includes budget, turns and permission flags", () => {
    const a = buildArgs(base, "hi");
    expect(a).toContain("--max-budget-usd");
    expect(a).toContain("--max-turns");
    expect(a.slice(0, 2)).toEqual(["-p", "hi"]);
  });

  it("S3 maps model, tools, mcp and extra args", () => {
    const a = buildArgs({ ...base, model: "opus", allowed_tools: "Read,Edit", disallowed_tools: "Bash", mcp_config: "m.json", extra_args: "--foo  --bar" }, "x");
    expect(a).toEqual(expect.arrayContaining(["--model", "opus", "--allowedTools", "Read,Edit", "--disallowedTools", "Bash", "--mcp-config", "m.json", "--foo", "--bar"]));
  });

  it("S3 PATCH persists settings and rejects bad values", async () => {
    const app = createApp(openDb(":memory:"));
    const card = await (await app.request("/api/cards", req("POST", { title: "A" }))).json();
    expect(card.max_turns).toBe(20);
    const ok = await app.request(`/api/cards/${card.id}/settings`, req("PATCH", { max_turns: 5, model: "sonnet" }));
    expect(await ok.json()).toMatchObject({ max_turns: 5, model: "sonnet" });
    for (const bad of [{ max_turns: 0 }, { max_budget_usd: 9999 }, { work_mode: "yolo" }, { token_limit: 5 }, { timeout_sec: 1.5 }]) {
      expect((await app.request(`/api/cards/${card.id}/settings`, req("PATCH", bad))).status).toBe(400);
    }
    expect((await app.request("/api/cards/999/settings", req("PATCH", { model: "x" }))).status).toBe(404);
  });

  it("S3 spawns the fake claude with the card's flags and directory", async () => {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), "cb-")));
    const out = join(dir, "argv.json");
    process.env.FAKE_ARGV_FILE = out;
    const { done } = spawnClaude({ ...base, directory: dir, max_turns: 7 }, "do it", FAKE);
    expect((await done).code).toBe(0);
    const rec = JSON.parse(readFileSync(out, "utf8"));
    expect(rec.cwd).toBe(dir);
    expect(rec.argv).toEqual(expect.arrayContaining(["--max-turns", "7"]));
    delete process.env.FAKE_ARGV_FILE;
  });

  it("kills a hung run at the timeout", async () => {
    process.env.FAKE_MODE = "hang";
    const { done } = spawnClaude({ ...base, timeout_sec: 1 }, "x", FAKE);
    expect(await done).toMatchObject({ timedOut: true });
    delete process.env.FAKE_MODE;
  }, 10000);
});
