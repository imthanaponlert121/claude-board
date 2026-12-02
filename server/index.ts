import { serve } from "@hono/node-server";
import { createApp } from "./app.js";
import { openDb } from "./db.js";

const port = Number(process.env.PORT ?? 3001);
const db = openDb(process.env.DB_PATH ?? "claude-board.db");
serve({ fetch: createApp(db).fetch, port }, () => {
  console.log(`claude-board server on :${port}`);
});
