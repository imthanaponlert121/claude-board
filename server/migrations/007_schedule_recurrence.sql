ALTER TABLE cards ADD COLUMN schedule_every_days INTEGER NOT NULL DEFAULT 1; -- repeat interval in days (7 = weekly)
ALTER TABLE cards ADD COLUMN schedule_date TEXT NOT NULL DEFAULT '';         -- next run date (local YYYY-MM-DD)
UPDATE cards SET schedule_date = date('now', 'localtime') WHERE schedule_time != '';
-- last_scheduled (006) is no longer read; schedule_date replaces it.
