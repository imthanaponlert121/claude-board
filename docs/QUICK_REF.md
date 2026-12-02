# Quick Reference

Read when you need a command or a stack detail that CLAUDE.md does not cover.

## Commands
### Development
```
npm install
npm run dev      # server + web
npm test         # unit + integration (fake claude)
npm run typecheck
npm run build
```
### Database
```
npm run db:migrate
```
### Deployment
```
docker compose up -d --build
```

## Tech Stack
| Layer | Technology |
|-------|------------|
| Language | TypeScript |
| Backend | Node, Hono, better-sqlite3, Vitest |
| Frontend | React, drag-and-drop board, shadcn/ui (new-york, Tailwind v4; add parts with `npx shadcn@latest add <name>` into web/src/components/ui, import via `@/`) |
| Data | SQLite |
| Runner | `claude -p` child process, stream-json output |
| Hosting | Docker on personal server, Tailscale/local only |
| CI | GitHub Actions |
