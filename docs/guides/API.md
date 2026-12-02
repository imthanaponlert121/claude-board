# API

Read when adding or changing an endpoint or the live-log stream.

Status: built so far: `GET /api/health`, `GET /api/columns`, `GET/POST /api/cards`, `PATCH /api/cards/:id/settings` (validated, hard caps on budget/turns/timeout), `POST /api/cards/:id/move` (manual moves into Planning/Working/Checking are rejected). No auth yet. Rest is planned.

- REST over JSON, behind app-password session cookie. No public access.
- Resources: `cards`, `columns`, `runs`, `templates`, `schedules`, `settings`.
- Card actions: `POST /cards/:id/run`, `/stop`, `/approve-plan`, `/approve`, `/reject`, `/request-changes`, `/grant-run`, `/retry`.
- Live log: Server-Sent Events at `GET /runs/:id/stream`, relaying `claude -p --output-format stream-json`.
- State changes go through one server-side transition function. The UI never sets a column directly for automated stages.
- Run cap, budget, turn limit and timeout are checked server-side before every spawn.
- Columns: Todolist, Send-To-Claude, Planning, Reviewing, Working, Checking, Failed, Wait-For-Approve, Done.
