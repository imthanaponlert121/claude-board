#!/usr/bin/env node
// Fake `claude`: echoes argv as one stream-json line. Env FAKE_MODE=hang|fail.
import { writeFileSync } from "node:fs";
if (process.env.FAKE_ARGV_FILE) writeFileSync(process.env.FAKE_ARGV_FILE, JSON.stringify({ argv: process.argv.slice(2), cwd: process.cwd() }));
if (process.env.FAKE_MODE === "stream") for (let i = 1; i <= 3; i++) { console.log(JSON.stringify({ type: "assistant", n: i })); await new Promise((r) => setTimeout(r, 50)); }
console.log(JSON.stringify({ type: "result", total_cost_usd: 0.01, result: "PLAN: step 1" }));
if (process.env.FAKE_MODE === "hang") setInterval(() => {}, 1000);
else process.exit(process.env.FAKE_MODE === "fail" ? 3 : 0);
