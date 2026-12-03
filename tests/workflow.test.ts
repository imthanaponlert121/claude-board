import { describe, expect, it } from "vitest";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { readFileSync } from "node:fs";
import Database from "better-sqlite3";
import { readFileSync as read, readdirSync } from "node:fs";
import { buildArgs, mcpConfigFor } from "../server/claude.js";
import { RunProgress } from "../server/progress.js";
import { autoRunDue } from "../server/scheduler.js";
import { openDb } from "../server/db.js";
import { col, fullRun, post, req, setup, settle } from "./helpers.js";

const argvOf = (file: string) => JSON.parse(readFileSync(file, "utf8")).argv as string[];
const flag = (a: string[], f: string) => a[a.indexOf(f) + 1];
const base = { directory: "", model: "", max_budget_usd: 1, max_turns: 20, timeout_sec: 30, work_mode: "manual", allowed_tools: "", disallowed_tools: "", mcp_config: "", extra_args: "" };

describe("gates cannot be bypassed", () => {
  it("S4 Run always plans first, from any column; work run needs approval", async () => {
    const { db, app, mk } = setup();
    for (const column of ["Todolist", "Send-To-Claude", "Failed", "Done"]) {
      const id = await mk();
      await post(app, `/api/cards/${id}/move`, { column });
      await post(app, `/api/cards/${id}/run`); await settle(db);
      expect(col(db, id)).toBe("Reviewing");
      expect(db.prepare("SELECT kind FROM runs WHERE card_id=?").all(id)).toEqual([{ kind: "plan" }]);
    }
  });

  it("S4 approve, approve-result and request-changes are rejected out of order", async () => {
    const { db, app, mk } = setup();
    const id = await mk();
    expect((await post(app, `/api/cards/${id}/approve`)).status).toBe(409);
    expect((await post(app, `/api/cards/${id}/request-changes`, { note: "x" })).status).toBe(409);
    expect((await post(app, `/api/cards/${id}/approve-result`)).status).toBe(409);
    expect((await post(app, `/api/cards/${id}/move`, { column: "Working" })).status).toBe(400);
    await post(app, `/api/cards/${id}/run`); await settle(db);
    expect((await post(app, `/api/cards/${id}/approve-result`)).status).toBe(409); // plan done, still gate 1
    await post(app, `/api/cards/${id}/approve`); await settle(db);
    expect(col(db, id)).toBe("Wait-For-Approve"); // work run never reaches Done by itself
    expect((await post(app, `/api/cards/${id}/approve`)).status).toBe(409);
  });
});

describe("work mode and connectors", () => {
  it("S3 work modes map to different --permission-mode flags", () => {
    const f = (m: string) => flag(buildArgs({ ...base, work_mode: m }, "x"), "--permission-mode");
    expect([f("plan"), f("manual"), f("auto"), f("nonsense")]).toEqual(["plan", "default", "bypassPermissions", "plan"]);
    expect(buildArgs(base, "x")).toEqual(expect.arrayContaining(["--max-turns", "--max-budget-usd", "--strict-mcp-config"]));
    expect(flag(buildArgs(base, "x"), "--append-system-prompt")).toMatch(/Plain text only[\s\S]*at most 10 short lines/);
    expect(buildArgs(base, "x", { resume: "abc" })).toEqual(expect.arrayContaining(["--resume", "abc"]));
  });

  it("S3 work run uses the card's mode; only selected connectors reach the MCP config", async () => {
    const connectors = async () => [
      { name: "claude.ai Docs", target: "https://example.test/mcp", status: "Connected", connected: true },
      { name: "local", target: "npx foo -y", status: "Connected", connected: true },
    ];
    const { db, app, mk } = setup({ connectors });
    const id = await mk();
    const patch = (body: unknown) => app.request(`/api/cards/${id}`, req("PATCH", body));
    expect((await patch({ work_mode: "auto", connectors: ["local"] })).status).toBe(200);
    expect((await patch({ connectors: ["nope"] })).status).toBe(400);
    expect((await patch({ work_mode: "yolo" })).status).toBe(400);
    const card = await (await app.request("/api/cards")).json();
    expect(card[0]).toMatchObject({ work_mode: "auto", connectors: ["local"] });
    await post(app, `/api/cards/${id}/run`); await settle(db);
    const file = join(tmpdir(), `argv-wm-${Date.now()}.json`);
    process.env.FAKE_ARGV_FILE = file;
    try { await post(app, `/api/cards/${id}/approve`); await settle(db); } finally { delete process.env.FAKE_ARGV_FILE; }
    const a = argvOf(file);
    expect(flag(a, "--permission-mode")).toBe("bypassPermissions");
    expect(a).toContain("--strict-mcp-config");
    const cfg = JSON.parse(read(flag(a, "--mcp-config")!, "utf8"));
    expect(Object.keys(cfg.mcpServers)).toEqual(["local"]);
    expect(cfg.mcpServers.local).toEqual({ command: "npx", args: ["foo", "-y"] });
    expect(mcpConfigFor([{ name: "claude.ai Docs", target: "https://example.test/mcp" }]).mcpServers).toHaveProperty("claude.ai_Docs");
  });
});

describe("token parsing and progress", () => {
  it("counts a repeated assistant message id once and takes the result totals", () => {
    const p = new RunProgress();
    const u = (i: number, o: number) => ({ input_tokens: i, output_tokens: o, cache_read_input_tokens: 10, cache_creation_input_tokens: 5 });
    p.push(JSON.stringify({ type: "assistant", message: { id: "a", usage: u(100, 20), content: [{ type: "tool_use", name: "Read", input: { file_path: "x.ts" } }] } }));
    p.push(JSON.stringify({ type: "assistant", message: { id: "a", usage: u(100, 20), content: [{ type: "text", text: "hello" }] } }));
    p.push(JSON.stringify({ type: "assistant", message: { id: "b", usage: u(50, 5), content: [] } }));
    expect(p.state).toMatchObject({ input_tokens: 150, output_tokens: 25, cache_tokens: 30, turns: 2, activity: "hello" });
    p.push("not json");
    p.push(JSON.stringify({ type: "result", session_id: "s9", num_turns: 3, usage: u(900, 90), result: "done" }));
    expect(p.state).toMatchObject({ input_tokens: 900, output_tokens: 90, cache_tokens: 15, turns: 3, session_id: "s9" });
    expect(p.needsInput("work")).toBe("");
  });

  it("detects needs-input: denial, question, and ignores ExitPlanMode", () => {
    const r = (o: object) => { const p = new RunProgress(); p.push(JSON.stringify({ type: "result", is_error: false, ...o })); return p; };
    expect(r({ result: "ok", permission_denials: [{ tool_name: "ExitPlanMode" }] }).needsInput("plan")).toBe("");
    expect(r({ result: "x", permission_denials: [{ tool_name: "Edit", tool_input: { file_path: "a.ts" } }] }).needsInput("work")).toContain("Edit a.ts");
    expect(r({ result: "Which file?" }).needsInput("work")).toBe("Which file?");
    expect(r({ result: "Which file?" }).needsInput("plan")).toBe("");
    expect(r({ result: "Which file?", is_error: true }).needsInput("work")).toBe("");
  });

  it("S4 live run stores session id, tokens, turns and the current action", async () => {
    const { db, app, mk } = setup();
    process.env.FAKE_MODE = "slow";
    try {
      const id = await mk();
      await post(app, `/api/cards/${id}/run`);
      let live: any;
      for (let i = 0; i < 40 && !live?.run_activity; i++) { await new Promise((r) => setTimeout(r, 25)); live = (await (await app.request("/api/cards")).json())[0]; }
      expect(live.run_status).toBe("running");
      expect(live.run_activity).toMatch(/Using (Read|Edit)|Reading the file/); // which one depends on how fast the fake is
      expect(live.run_tokens).toBeGreaterThan(0);
      await settle(db);
      const done = (await (await app.request("/api/cards")).json())[0];
      expect(done).toMatchObject({ session_id: "fake-session-1", run_tokens: 2000, run_turns: 2, token_limit: 200000 });
    } finally { delete process.env.FAKE_MODE; }
  });
});

describe("needs input and reply", () => {
  it("S4 a denial or question flags the card; reply resumes the session without using a run", async () => {
    const { db, app, mk } = setup();
    process.env.FAKE_MODE = "ask";
    const id = await mk();
    try {
      await post(app, `/api/cards/${id}/run`); await settle(db);
      await post(app, `/api/cards/${id}/approve`); await settle(db);
    } finally { delete process.env.FAKE_MODE; }
    const card = (await (await app.request("/api/cards")).json())[0];
    expect(card).toMatchObject({ column: "Working", needs_input: true, runs_used: 1, session_id: "fake-session-1" });
    expect(card.needs_input_text).toContain("Which one");
    expect((await post(app, `/api/cards/${id}/reply`, { text: "  " })).status).toBe(400);
    const file = join(tmpdir(), `argv-reply-${Date.now()}.json`);
    process.env.FAKE_ARGV_FILE = file;
    try { expect((await post(app, `/api/cards/${id}/reply`, { text: "the first one" })).status).toBe(201); await settle(db); } finally { delete process.env.FAKE_ARGV_FILE; }
    const a = argvOf(file);
    expect(a[1]).toBe("the first one");
    expect(flag(a, "--resume")).toBe("fake-session-1");
    expect(a).toContain("--max-turns"); // limits stay on resumes
    expect(db.prepare("SELECT needs_input n, runs_used u, \"column\" c FROM cards WHERE id=?").get(id)).toEqual({ n: 0, u: 1, c: "Wait-For-Approve" });
    expect((await post(app, `/api/cards/${id}/reply`, { text: "again" })).status).toBe(409);
  });

  it("manual-mode permission denial flags the card", async () => {
    const { db, app, mk } = setup();
    const id = await mk();
    await post(app, `/api/cards/${id}/run`); await settle(db);
    process.env.FAKE_MODE = "deny";
    try { await post(app, `/api/cards/${id}/approve`); await settle(db); } finally { delete process.env.FAKE_MODE; }
    const c = db.prepare("SELECT needs_input n, needs_input_text t FROM cards WHERE id=?").get(id) as any;
    expect(c.n).toBe(1);
    expect(c.t).toContain("Edit src/a.ts");
    expect(c.t).not.toContain("ExitPlanMode");
  });
});

describe("auto-run", () => {
  it("S8 default delay is 60 min, configurable; moving into Send-To-Claude sets auto_run_at", async () => {
    const { app, mk } = setup();
    expect(await (await app.request("/api/settings")).json()).toEqual({ auto_run_delay_minutes: 60, tokens_per_usd: 200000 });
    const id = await mk();
    const t0 = Date.now();
    await post(app, `/api/cards/${id}/move`, { column: "Send-To-Claude" });
    let c = (await (await app.request("/api/cards")).json())[0];
    expect(Date.parse(c.auto_run_at) - t0).toBeGreaterThan(59 * 60_000);
    expect(Date.parse(c.auto_run_at) - t0).toBeLessThan(61 * 60_000);
    expect((await app.request("/api/settings", req("PATCH", { auto_run_delay_minutes: -1 }))).status).toBe(400);
    await app.request("/api/settings", req("PATCH", { auto_run_delay_minutes: 1 }));
    await post(app, `/api/cards/${id}/move`, { column: "Todolist" });
    await post(app, `/api/cards/${id}/move`, { column: "Send-To-Claude" });
    c = (await (await app.request("/api/cards")).json())[0];
    expect(Date.parse(c.auto_run_at) - Date.now()).toBeLessThan(61_000);
    await post(app, `/api/cards/${id}/move`, { column: "Todolist" });
    expect((await (await app.request("/api/cards")).json())[0].auto_run_at).toBe("");
    await app.request("/api/settings", req("PATCH", { auto_run_delay_minutes: 0 }));
    await post(app, `/api/cards/${id}/move`, { column: "Send-To-Claude" });
    expect((await (await app.request("/api/cards")).json())[0].auto_run_at).toBe("");
  });

  it("S8 due cards get a plan run only, once; per-card override works; not-yet-due waits", async () => {
    const { db, app, runner, mk } = setup();
    const id = await mk(), later = await mk();
    for (const x of [id, later]) await post(app, `/api/cards/${x}/move`, { column: "Send-To-Claude" });
    const at = new Date(Date.now() + 5 * 60_000);
    expect((await app.request(`/api/cards/${id}`, req("PATCH", { auto_run_at: at.toISOString() }))).status).toBe(200);
    expect((await app.request(`/api/cards/${id}`, req("PATCH", { auto_run_at: "garbage" }))).status).toBe(400);
    expect(autoRunDue(db, runner, new Date(at.getTime() - 1000))).toEqual([]);
    expect(autoRunDue(db, runner, at)).toEqual([id]);
    await settle(db);
    expect(col(db, id)).toBe("Reviewing"); // stops at gate 1
    expect(db.prepare("SELECT kind FROM runs WHERE card_id=?").all(id)).toEqual([{ kind: "plan" }]);
    expect(autoRunDue(db, runner, at)).toEqual([]);
    expect(col(db, later)).toBe("Send-To-Claude");
  });
});

describe("migration 008", () => {
  it("keeps old cards and maps permission_mode to work_mode", () => {
    const dir = join(__dirname, "..", "server", "migrations");
    const db = new Database(":memory:");
    db.exec("CREATE TABLE _migrations (name TEXT PRIMARY KEY)");
    const files = readdirSync(dir).filter((f) => f.endsWith(".sql")).sort();
    for (const f of files.filter((f) => f < "008")) db.exec(read(join(dir, f), "utf8"));
    const ins = db.prepare("INSERT INTO cards (title, prompt, permission_mode, max_turns) VALUES (?, 'p', ?, 7)");
    for (const m of ["plan", "acceptEdits", "default", "bypassPermissions"]) ins.run(m, m);
    db.prepare("INSERT INTO runs (card_id, cost_usd) VALUES (1, 0.5)").run();
    db.exec(read(join(dir, files.find((f) => f.startsWith("008"))!), "utf8"));
    expect(db.prepare("SELECT title t, work_mode w, max_turns m, connectors c, session_id s, needs_input n, auto_run_at a FROM cards ORDER BY id").all()).toEqual([
      { t: "plan", w: "plan", m: 7, c: "[]", s: "", n: 0, a: "" },
      { t: "acceptEdits", w: "auto", m: 7, c: "[]", s: "", n: 0, a: "" },
      { t: "default", w: "manual", m: 7, c: "[]", s: "", n: 0, a: "" },
      { t: "bypassPermissions", w: "auto", m: 7, c: "[]", s: "", n: 0, a: "" },
    ]);
    expect(db.prepare("SELECT cost_usd c, input_tokens i, turns t FROM runs").get()).toEqual({ c: 0.5, i: 0, t: 0 });
    expect(openDb(":memory:").prepare("SELECT value FROM settings WHERE key='auto_run_delay_minutes'").get()).toEqual({ value: "60" });
  });
});
