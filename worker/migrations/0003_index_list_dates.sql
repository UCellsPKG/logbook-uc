-- Index the date each list is read by, now that viewer.html reads
-- Parameter Changes and Downtime a quarter at a time through /rows.
-- Indexes only; no data changes.
--
-- Run with (the --file import route failed with internal error 7500 on
-- 2026-12-04, so send the statements with --command):
--   cd worker
--   wrangler d1 execute logbook-uc-db --remote --command "CREATE INDEX IF NOT EXISTS idx_para_change_time ON para_changes(change_time); CREATE INDEX IF NOT EXISTS idx_dt_occurrence_time ON downtimes(occurrence_time);"

CREATE INDEX IF NOT EXISTS idx_para_change_time ON para_changes(change_time);
CREATE INDEX IF NOT EXISTS idx_dt_occurrence_time ON downtimes(occurrence_time);
