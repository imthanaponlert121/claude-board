#!/usr/bin/env node
// Fake `claude`: emits stream-json with a session id and token usage. Never spends tokens.
// Env: FAKE_MODE=hang|fail|stream|slow|ask|deny  FAKE_ARGV_FILE=<path> records argv/cwd  FAKE_SESSION=<id> (default fake-session-1)
//   stream: 3 assistant lines   slow: tool events 100 ms apart (live progress)   ask: result ends with a question
//   deny: result lists permission_denials (manual mode)   hang: never exits
import { writeFileSync } from "node:fs";
if (process.argv[2] === "mcp") {
  console.log("Checking MCP server health…\n\nclaude.ai Docs: https://example.test/mcp - ✔ Connected\nlocal: npx foo - ✗ Failed to connect");
  process.exit(0);
}
if (process.env.FAKE_ARGV_FILE) writeFileSync(process.env.FAKE_ARGV_FILE, JSON.stringify({ argv: process.argv.slice(2), cwd: process.cwd() }));
const mode = process.env.FAKE_MODE;
const session_id = process.env.FAKE_SESSION ?? "fake-session-1";
const out = (o) => console.log(JSON.stringify(o));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const usage = (i, o) => ({ input_tokens: i, output_tokens: o, cache_read_input_tokens: 100, cache_creation_input_tokens: 50 });
out({ type: "system", subtype: "init", session_id });
if (mode === "stream") for (let i = 1; i <= 3; i++) { out({ type: "assistant", n: i }); await wait(50); }
if (mode === "slow") {
  out({ type: "assistant", session_id, message: { id: "m1", usage: usage(1000, 200), content: [{ type: "tool_use", name: "Read", input: { file_path: "src/a.ts" } }] } });
  await wait(100);
  out({ type: "assistant", session_id, message: { id: "m1", usage: usage(1000, 200), content: [{ type: "text", text: "Reading the file" }] } }); // same message id: counted once
  await wait(100);
  out({ type: "assistant", session_id, message: { id: "m2", usage: usage(500, 300), content: [{ type: "tool_use", name: "Edit", input: { file_path: "src/a.ts" } }] } });
  await wait(100);
}
const result = { type: "result", subtype: "success", is_error: false, session_id, total_cost_usd: 0.01, num_turns: 2, usage: usage(1500, 500), result: "PLAN: step 1", permission_denials: [] };
if (mode === "ask") result.result = "I found two config files. Which one should I change?";
if (mode === "deny") {
  result.result = "I could not edit the file.";
  result.permission_denials = [{ tool_name: "Edit", tool_use_id: "t1", tool_input: { file_path: "src/a.ts" } }, { tool_name: "ExitPlanMode", tool_use_id: "t2", tool_input: {} }];
}
out(result);
if (mode === "hang") setInterval(() => {}, 1000);
else process.exit(mode === "fail" ? 3 : 0);
