# Idea and goal
Single-user kanban web-app that runs headless Claude Code (`claude -p`) on cards (code, reports, research, news) using the user's Claude account connectors (Docs, Drive). Goal: automate work while capping token use via run/budget/turn limits. Self-hosted, Tailscale/local only, public GitHub repo.
Out of scope: teams/roles/multi-tenancy, API-key-only mode, multiple boards (later).

# Stack
- Language/backend: TypeScript, Node (Hono or Fastify)
- Frontend: React
- Data: SQLite
- Hosting: personal server, Docker (mounts `claude` login + folders)
- Access: Tailscale/local + app password
- API: yes (REST + live-log stream) / database: yes / tests: yes (unit, fake `claude`, GitHub Actions CI) / deploy: yes (Docker)

# Features
Must
1. F1 Drag-drop board, 9 columns
2. F2 Run/Stop with live log
3. F3 Per-card settings
4. F4 Cost and token dashboard
5. F5 Templates with Easy/Medium/Hard tiers
6. F6 Scheduled cards, opt-in auto-run, daily cap
Should
7. F7 Notifications on Wait-For-Approve/Failed
8. F8 Per-card run history, full transcript
Later
9. F9 Multiple boards/projects

# User case scenarios
S1 (F1): User must be able to drag cards between columns so that planning is manual. Done when: a dragged card persists after reload.
S2 (F2): User must be able to press Run on a Send-To-Claude card so that Claude plans, then works. Done when: card enters Planning with streaming log; Stop kills the process.
S3 (F3): User must be able to set directory, model, budget, turns, permissions, tools, connectors per card so that runs are bounded. Done when: `claude -p` is spawned with those flags.
S4 (F3): User must be able to approve or edit the plan in Reviewing so that Working starts as intended. Done when: approved plan text is used in the Working run.
S5 (F3): Run cap (1-2/card, global max 2) stops further Working runs. Done when: extra run is blocked until user grants it.
S6 (F2): Failure (exit, budget, timeout, failed Checking) moves card to Failed. Done when: user can retry, edit+retry, or return to Todolist.
S7 (F2): User must be able to Approve, Reject or Request changes at Wait-For-Approve so that results are accepted or iterated. Done when: Approve moves card to Done; changes use next run if allowed.
S8 (F4): User must be able to see tokens and cost per run and total. Done when: dashboard matches run records.
S9 (F5): User must be able to create cards from templates/tiers so that settings are pre-filled. Done when: new card has template values.
S10 (F6): User must be able to schedule a card so that clones appear on tick. Done when: clone appears at time; auto-run only if enabled, within daily cap.

# Decisions log
New standalone app, not a Kanboard plugin - full control of the run model
Planning is a cheap plan-mode call that first reviews the prompt, never asks the user questions (assumptions go in the plan) and returns only the final plain-text plan;, not counted as a run - keeps the cap meaningful
Working+Checking is one run - one `claude -p` call
Global concurrency limit configurable, default 1 - predictable tokens
Git worktree per card if repo, else direct - protect code, support non-code
Connectors via user's Claude login - no Google credentials in app
Results are Markdown panel plus files plus Drive links - fits non-code tasks
Auto-run opt-in with daily cap - token safety

# Open questions
None
