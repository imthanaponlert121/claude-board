# Contributing

1. Run `npm install`, then `npm test` and `npm run typecheck` before any pull request.
2. Tests use the fake `claude` in tests/fake-claude.mjs. Never spend real tokens in tests.
3. Every `claude -p` spawn must keep budget, turn and timeout limits.
4. Never commit secrets, `.env`, databases or the `claude` login.
5. Review database migrations before deploying.
