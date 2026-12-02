import { serve } from "@hono/node-server";
import { createApp } from "./app.js";
import { openDb } from "./db.js";
import { Runner } from "./runner.js";
import { ntfyNotifier } from "./notify.js";
import { startScheduler } from "./scheduler.js";

const port = Number(process.env.PORT ?? 3001);
const db = openDb(process.env.DB_PATH ?? "claude-board.db");
const runner = new Runner(db, process.env.CLAUDE_BIN, ntfyNotifier());
startScheduler(db, runner);
serve({ fetch: createApp(db, runner).fetch, port }, () => {
  console.log(`claude-board server on :${port}`);
});
