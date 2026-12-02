CREATE TABLE runs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  card_id INTEGER NOT NULL REFERENCES cards(id),
  status TEXT NOT NULL DEFAULT 'running', -- running|done|failed|stopped|timeout
  exit_code INTEGER,
  cost_usd REAL NOT NULL DEFAULT 0,
  log TEXT NOT NULL DEFAULT '',
  started_at TEXT NOT NULL DEFAULT (datetime('now')),
  ended_at TEXT
);
CREATE INDEX runs_card ON runs(card_id);
