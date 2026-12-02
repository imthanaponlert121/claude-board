# Testing

Read when writing tests or using the fake `claude`.

- Unit tests: state transitions, run-cap logic, flag building, scheduler.
- Integration tests: spawn a fake `claude` binary (in `tests/`) that emits canned stream-json, exits with chosen codes, or hangs to test Stop and timeout.
- Never call the real `claude` in tests. No tokens spent in CI.
- CI: GitHub Actions runs typecheck and `npm test` on every push and PR.
- Each scenario S1-S10 in [brief.md](../plan/brief.md) needs at least one test whose name cites its id.

- Fake binary: `tests/fake-claude.mjs`. Set `FAKE_MODE=hang|fail`, `FAKE_ARGV_FILE=<path>` to record argv/cwd. `spawnClaude` takes the binary as an argument (or `CLAUDE_BIN`).
