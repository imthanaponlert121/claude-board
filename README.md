# claude-board

Single-user kanban board that runs headless Claude Code (`claude -p`) on cards: code, reports and research. Every run has hard budget, turn and timeout limits.

Self-hosted. Use it locally or over Tailscale only. There is no login, so never expose it to the internet.

## Features

1. Kanban cards that start Claude Code runs
2. Approve, reject or request changes before a card is done
3. Run history, live logs and metrics
4. Server-side run cap: 1-2 runs per card, 2 globally
5. Optional ntfy push notifications

## Requirements

1. Node 20 or newer
2. The `claude` CLI installed and logged in (account login, not an API key)

## Quick start

    npm install
    npm run dev
    npm test
    npm run build
    npm start

Tests use a fake `claude` binary. They never spend real tokens.

## Configuration

Copy `.env.example` to `.env`. Variables: PORT, DB_PATH, AUTO_DAILY_CAP, NTFY_URL.

## Limits

Every `claude -p` spawn carries a max budget (USD), max turns and a timeout. A run that hits a limit moves the card to Failed.

## Docker

See the deployment guide. Mount your `claude` login directory and a data volume. Never commit the login or `.env`.

## Docs

1. docs/guides/API.md
2. docs/guides/DATABASE.md
3. docs/guides/TESTING.md
4. docs/guides/DEPLOYMENT.md
5. docs/plan/roadmap.md

## License

MIT
