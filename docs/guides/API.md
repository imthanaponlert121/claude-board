# API

Read when adding or changing an endpoint or the live-log stream.

Status: built so far: `GET /api/health`, `GET /api/columns`, `GET/POST /api/cards`, `PATCH /api/cards/:id` (title, prompt), `PATCH /api/cards/:id/settings` (validated, hard caps on budget/turns/timeout), `POST /api/cards/:id/move` (manual moves into Planning/Working/Checking are rejected). `POST /api/cards/:id/run` (201 `{run}`; 400 no prompt, 404, 409 card already running, 429 global cap 2), `POST /api/cards/:id/stop` (409 if idle), `GET /api/cards/:id/runs`, `GET /api/runs/:id/stream` (SSE events `log`/`end`, replays stored log first). `GET /api/fs/dirs?path=` (folder picker: sub-directories only, hidden skipped, defaults to home; 400 if not a readable directory; no auth yet, so it exposes directory names to anyone who can reach the app). Result review (Wait-For-Approve only, else 409): `POST /api/cards/:id/approve-result` → Done, `/reject` → Todolist, `/request-changes` `{note}` → new Working run with the note appended (counts toward the 2-run card limit; 429 when used up). New cards get `run_cap` 2 (hidden in the UI). Plan flow: Run on a Send-To-Claude card is a plan-mode call (Planning → Reviewing, plan in `plan_text`, not counted). `POST /api/cards/:id/approve` `{plan_text?}` (Reviewing only; 409 otherwise) saves the plan and starts the Working run with it appended to the prompt. Working runs are capped by `run_cap` (default 1): extra run → 429 until `POST /api/cards/:id/grant` (+1, max 2; 409 at max). Run ends: exit 0 → Wait-For-Approve; failed/timeout/stopped → Failed. No auth yet. Rest is planned.

- REST over JSON, behind app-password session cookie. No public access.
- Resources: `cards`, `columns`, `runs`, `templates`, `schedules`, `settings`.
- Views: `GET /api/dashboard` (counts, running, recent runs, 14-day runs), `GET /api/calendar?from=&to=` (scheduled occurrences + past runs), `GET /api/calendar.ics` (recurring cards as iCal for Google Calendar), `GET /api/connectors` (parsed `claude mcp list`, cached 60 s, no tokens used).
- Templates carry `name`, `tagline`, `description`, `examples`; ids stay `easy|medium|hard`.
- Card actions: `POST /cards/:id/run`, `/stop`, `/approve` (built, plan), `/approve-result`, `/reject`, `/request-changes`, `/grant` (built), `/retry`.
- Live log: Server-Sent Events at `GET /runs/:id/stream`, relaying `claude -p --output-format stream-json`.
- State changes go through one server-side transition function. The UI never sets a column directly for automated stages.
- Run cap, budget, turn limit and timeout are checked server-side before every spawn.
- Columns: Todolist, Send-To-Claude, Planning, Reviewing, Working, Checking, Failed, Wait-For-Approve, Done.
