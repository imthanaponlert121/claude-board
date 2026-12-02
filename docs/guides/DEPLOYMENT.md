# Deployment

Read when building the image or deploying to the server.

- Target: personal server, Docker, reachable only over Tailscale or locally. Never expose to the open internet.
- Container needs `claude` installed and the host's `claude` login dir mounted. Connectors work only with the account login, not an API key.
- Mount the project folders Claude may work in. Keep the list minimal.
- Config via env vars (app password, port, data dir, global concurrency). Never commit `.env`.
- SQLite file and transcripts live in a mounted data volume; back it up.
- Public repo: provide `docker-compose.example.yml` and `.env.example` only.
- Optional env: `NTFY_URL` (ntfy-compatible topic URL; push on Wait-For-Approve/Failed, sends only card title and outcome; use a private topic), `AUTO_DAILY_CAP` (max auto-run scheduled clones per day, default 3).
