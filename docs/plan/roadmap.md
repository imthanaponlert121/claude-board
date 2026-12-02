# Roadmap

Read when you need to know what to do next. Requirements are in [brief.md](brief.md).

## Status
M1 scaffold and M2 board committed (CI run pending first push; M2 browser reload check still manual). M3 built locally: per-card settings, `buildArgs`/`spawnClaude` with fake `claude` tests. M4 committed: run, Stop, SSE live log, caps enforced server-side, plus web Run/Stop buttons and log pane (UI not yet checked in a browser). M5 server built: plan run (Send-To-Claude -> Planning -> Reviewing), `/approve` with edited plan feeds the Working run, per-card `run_cap` with `/grant`. M5 web built: plan editor + Approve in Reviewing, runs counter and Grant button (UI not yet checked in a browser). Review round 2: cost/time/runs UI removed (subscription user; safety limits stay as hidden defaults under a collapsed section), output tabs, Approve/Request changes/Reject at Wait-For-Approve. M6 templates built (server /api/templates, template field on card create, dropdown in the add form; cost dashboard dropped with the cost UI; web not yet checked in a browser). M7 built: recurring schedule per card (every N days/weeks, time, selectable next-run date) (`PATCH /api/cards/:id/schedule`), `server/scheduler.ts` ticks every 30 s and clones due cards, opt-in auto-run starts a plan run within `AUTO_DAILY_CAP` (default 3/day); migrations 006-007 need review before deploy. Card Delete button added (refused while running). M8 built: notifications on Wait-For-Approve/Failed (ntfy push via optional NTFY_URL, plus browser notifications while the page is open; user Stop and finished plans stay silent), per-card run history with full transcripts (`GET /api/runs/:id`). UI round 3 built: compact columns with bigger cards (settings shown on the card), + button on Todolist and Send-To-Claude, explained templates, Dashboard, Calendar (Google Calendar links + .ics), Connectors view (browser not yet checked). All milestones built; remaining work is browser checks, first CI run and deploy.

## Milestones
| # | Milestone | Done when |
|---|-----------|-----------|
| 1 | Scaffold app and CI | `npm test` passes in GitHub Actions |
| 2 | Board with 9 columns | Dragged card persists after reload |
| 3 | Per-card settings | `claude -p` spawns with the card's flags |
| 4 | Run, Stop, live log | Streaming log shows; Stop kills the process |
| 5 | Plan, review, work flow | Approved plan feeds the Working run; run cap enforced |
| 6 | Cost dashboard, templates | Totals match run records; tiers prefill cards |
| 7 | Scheduled cards | Clone appears on tick; auto-run respects daily cap |
| 8 | Notifications, run history | Push on Wait-For-Approve; transcripts viewable |

## Decided
Standalone app: not a Kanboard plugin
Planning: cheap plan-mode call, not counted as a run
Working+Checking: one `claude -p` run
Access: Tailscale/local plus app password
Isolation: git worktree per card when the folder is a repo

## Risks
Run can pass limits within one turn; enforce budget and timeout flags
Docker needs the `claude` login mounted; connectors need account login
