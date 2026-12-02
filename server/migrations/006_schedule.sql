ALTER TABLE cards ADD COLUMN schedule_time TEXT NOT NULL DEFAULT ''; -- daily "HH:MM" local time, '' = not scheduled
ALTER TABLE cards ADD COLUMN auto_run INTEGER NOT NULL DEFAULT 0;    -- 1 = clones start a plan run on their own (opt-in)
ALTER TABLE cards ADD COLUMN last_scheduled TEXT NOT NULL DEFAULT ''; -- local date (YYYY-MM-DD) of the last clone
ALTER TABLE cards ADD COLUMN cloned_from INTEGER;                     -- source card id for scheduled clones
ALTER TABLE cards ADD COLUMN auto_started_on TEXT NOT NULL DEFAULT ''; -- local date the clone was auto-run (daily cap count)
