# claude-board

Single-user kanban web-app that runs headless Claude Code (`claude -p`) on cards (code, reports, research) with hard run, budget and turn limits. Self-hosted, Tailscale/local only.

Stack: TypeScript, Node (Hono or Fastify), React, SQLite, Docker

## Context Rules
1. Do not read docs to "get oriented". This file is enough to start.
2. Before a task, open only the doc whose "Read when" matches. Usually one, never the whole docs/ folder.
3. Never bulk-read (`cat docs/*`, several docs or folders "just in case"). Search first, then read the part you need.
4. docs/reference/ and .claude/ stay closed unless the task is about them.
5. When you add, move or remove a folder or doc, update the maps below in the same change.
6. Status questions: use docs/plan/roadmap.md, `git log -5` and one test run. Do not read source files to verify. Send broad code exploration to a subagent, and trim long command output with `head` or `grep`.

## Critical Rules
1. Never commit secrets, tokens, or the `claude` login/config (public repo).
2. Every `claude -p` spawn must carry budget, turn and timeout limits. Never run without them.
3. The run cap (1-2 Working runs per card, global max 2) is enforced server-side, not in the UI.
4. Tests use the fake `claude` binary. Never spend real tokens in tests.
5. Run tests and type checks before committing. Never force-push to main.
6. Review database migrations before deploying.
7. Context is limited to 400k tokens by .claude/hooks/token-guard. Run /compact when warned.

## Quick Start
```
npm install
npm run dev
npm test
npm run build
```

## Folder Map
| Folder | Holds |
|--------|-------|
| [docs/](docs/) | All documentation |
| [docs/plan/](docs/plan/) | Brief and roadmap |
| [docs/guides/](docs/guides/) | API, database, testing, deployment guides |
| [docs/reference/](docs/reference/) | Long references, troubleshooting |
| [docs/reference/troubleshooting/](docs/reference/troubleshooting/) | Known errors and fixes |
| [server/](server/) | Node backend, runner, scheduler |
| [web/](web/) | React frontend |
| [tests/](tests/) | Unit and integration tests, fake `claude` |
| [scripts/](scripts/) | Dev and deploy scripts |
| [.claude/](.claude/) | Hooks and settings |
| [.github/](.github/) | CI workflow |

## Docs
| Doc | Read when |
|-----|-----------|
| [docs/INDEX.md](docs/INDEX.md) | You do not know which doc to open |
| [docs/QUICK_REF.md](docs/QUICK_REF.md) | You need a command or stack detail |
| [docs/plan/brief.md](docs/plan/brief.md) | You need requirements, scenarios or decisions |
| [docs/plan/roadmap.md](docs/plan/roadmap.md) | You need status or the next step |
| [docs/guides/API.md](docs/guides/API.md) | Changing an endpoint or log stream |
| [docs/guides/DATABASE.md](docs/guides/DATABASE.md) | Changing the schema or a migration |
| [docs/guides/TESTING.md](docs/guides/TESTING.md) | Writing tests or using the fake `claude` |
| [docs/guides/DEPLOYMENT.md](docs/guides/DEPLOYMENT.md) | Building the image or deploying to the server |
| [CONTRIBUTING.md](CONTRIBUTING.md) / [SECURITY.md](SECURITY.md) | Contribution rules / security stance (repo root, with README, LICENSE, .env.example) |

## Troubleshooting
| Issue | Fix |
|-------|-----|
| `claude -p` not logged in inside Docker | Mount the `claude` login dir, see [DEPLOYMENT](docs/guides/DEPLOYMENT.md) |
| Run hits budget or turns | Card goes to Failed; raise limits or retry (uses a run) |
