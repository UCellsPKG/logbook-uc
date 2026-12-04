-- Add the damaged_parts table (파손 부품 기록, the PKG form's third tab).
-- New table only; para_changes and downtimes are untouched.
--
-- Run with:
--   cd worker
--   wrangler d1 execute logbook-uc-db --remote --file=./migrations/0002_add_damaged_parts.sql
--
-- (drop --remote to apply locally first if testing).

CREATE TABLE IF NOT EXISTS damaged_parts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  server_timestamp TEXT NOT NULL DEFAULT (datetime('now')),
  client_timestamp TEXT,
  process TEXT NOT NULL DEFAULT 'PKG',
  site TEXT,
  occurred_date TEXT NOT NULL,   -- 발생일자, YYYY-MM-DD
  section TEXT,
  anode_cathode TEXT,
  unit TEXT,
  assy TEXT,
  axis TEXT,                     -- 축
  part_name TEXT,                -- 교체부품명 / model no.
  part_number TEXT,              -- 품번
  maker TEXT,                    -- 메이커
  quantity INTEGER,              -- 수량
  affected_line TEXT,            -- 발생 호기
  donor_line TEXT,               -- 탈거 호기 (blank = not taken from another machine)
  remarks TEXT                   -- 비고
);

CREATE INDEX IF NOT EXISTS idx_dp_occurred_date ON damaged_parts(occurred_date);  -- /rows reads by date
CREATE INDEX IF NOT EXISTS idx_dp_process ON damaged_parts(process);
CREATE INDEX IF NOT EXISTS idx_dp_affected_line ON damaged_parts(affected_line);
CREATE INDEX IF NOT EXISTS idx_dp_part_number ON damaged_parts(part_number);
