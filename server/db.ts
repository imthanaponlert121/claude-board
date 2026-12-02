import Database from "better-sqlite3";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export type Db = Database.Database;

const dir = join(dirname(fileURLToPath(import.meta.url)), "migrations");

export function openDb(path: string): Db {
  const db = new Database(path);
  db.pragma("journal_mode = WAL");
  db.exec("CREATE TABLE IF NOT EXISTS _migrations (name TEXT PRIMARY KEY)");
  const done = new Set(db.prepare("SELECT name FROM _migrations").all().map((r: any) => r.name));
  for (const f of readdirSync(dir).filter((f) => f.endsWith(".sql")).sort()) {
    if (done.has(f)) continue;
    db.transaction(() => {
      db.exec(readFileSync(join(dir, f), "utf8"));
      db.prepare("INSERT INTO _migrations (name) VALUES (?)").run(f);
    })();
  }
  return db;
}
