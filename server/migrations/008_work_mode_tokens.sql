-- Work mode per card (plan|manual|auto), replacing the raw permission_mode flag. permission_mode stays in the table, unused.
ALTER TABLE cards ADD COLUMN work_mode TEXT NOT NULL DEFAULT 'manual';
UPDATE cards SET work_mode = CASE permission_mode
  WHEN 'plan' THEN 'plan'
  WHEN 'acceptEdits' THEN 'auto'
  WHEN 'bypassPermissions' THEN 'auto'
  ELSE 'manual' END;
ALTER TABLE cards ADD COLUMN connectors TEXT NOT NULL DEFAULT '[]';        -- JSON [{name, target}] resolved from `claude mcp list`
ALTER TABLE cards ADD COLUMN session_id TEXT NOT NULL DEFAULT '';           -- latest claude session (for --resume and "continue in Claude Code")
ALTER TABLE cards ADD COLUMN needs_input INTEGER NOT NULL DEFAULT 0;
ALTER TABLE cards ADD COLUMN needs_input_text TEXT NOT NULL DEFAULT '';
ALTER TABLE cards ADD COLUMN auto_run_at TEXT NOT NULL DEFAULT '';          -- ISO UTC; '' = no auto-run

ALTER TABLE runs ADD COLUMN input_tokens INTEGER NOT NULL DEFAULT 0;
ALTER TABLE runs ADD COLUMN output_tokens INTEGER NOT NULL DEFAULT 0;
ALTER TABLE runs ADD COLUMN cache_tokens INTEGER NOT NULL DEFAULT 0;
ALTER TABLE runs ADD COLUMN turns INTEGER NOT NULL DEFAULT 0;
ALTER TABLE runs ADD COLUMN last_activity TEXT NOT NULL DEFAULT '';

CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
INSERT INTO settings (key, value) VALUES ('auto_run_delay_minutes', '60'), ('tokens_per_usd', '200000');
