# Database

Read when changing the schema or writing a migration.

Status: only `cards` exists (`001_cards.sql`; `002_card_settings.sql` adds directory, model, max_budget_usd, max_turns, timeout_sec, permission_mode, allowed_tools, disallowed_tools, mcp_config, extra_args). `003_runs.sql` adds `runs` (card_id, status running|done|failed|stopped|timeout, exit_code, cost_usd, log, started_at, ended_at). `004_plan_flow.sql` adds cards.plan_text, run_cap (default 1, max 2), runs_used and runs.kind (plan|work). `005_run_cap_default.sql` sets run_cap 2 on existing cards. Migrations run at startup via `server/db.ts`. `008_work_mode_tokens.sql` adds cards.work_mode (plan|manual|auto, from permission_mode, which stays unused), connectors (JSON [{name,target}]), session_id, needs_input, needs_input_text, auto_run_at (ISO UTC, '' = none); runs.input_tokens, output_tokens, cache_tokens, turns, last_activity; and the `settings` table (auto_run_delay_minutes 60, tokens_per_usd 200000). cost_usd is still stored but not shown. Rest below is planned.
Build note: `tsc` does not copy `.sql` files to `dist/`; fix before the Docker build (M-deploy).

- `cards`: title, prompt, column, directory, model, tier, loop_limit, max_budget_usd, max_turns, permission_mode, allowed_tools, disallowed_tools, connectors, extra_args, run_cap, runs_used, plan_text, result_md.
- `runs`: card_id, kind (plan, work), started/ended, exit_code, tokens in/out, cost_usd, transcript path.
- `templates`: name, tier, settings JSON, prompt skeleton.
- `schedules`: card_id, cron, auto_run, daily_cap.
- `settings`: global concurrency limit (default 1), global run cap max (2).
- Migrations are plain SQL files, applied in order, reviewed before deploy.
- Store transcripts as files, keep only paths in the DB.
