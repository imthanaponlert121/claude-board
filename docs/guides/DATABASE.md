# Database

Read when changing the schema or writing a migration.

Status: not implemented. Planned SQLite tables; update as built.

- `cards`: title, prompt, column, directory, model, tier, loop_limit, max_budget_usd, max_turns, permission_mode, allowed_tools, disallowed_tools, connectors, extra_args, run_cap, runs_used, plan_text, result_md.
- `runs`: card_id, kind (plan, work), started/ended, exit_code, tokens in/out, cost_usd, transcript path.
- `templates`: name, tier, settings JSON, prompt skeleton.
- `schedules`: card_id, cron, auto_run, daily_cap.
- `settings`: global concurrency limit (default 1), global run cap max (2).
- Migrations are plain SQL files, applied in order, reviewed before deploy.
- Store transcripts as files, keep only paths in the DB.
