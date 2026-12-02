# Troubleshooting: Database

Reference only. Not loaded automatically.

## `SQLITE_BUSY` or database is locked
- Cause: concurrent runs writing at once without WAL mode
- Fix: enable WAL, use one writer connection, set a busy timeout

## Migration fails on deploy
- Cause: migration not tested against a copy of live data
- Fix: back up the data volume, test on a copy, then apply
