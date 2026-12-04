CREATE TABLE IF NOT EXISTS para_changes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  server_timestamp TEXT NOT NULL DEFAULT (datetime('now')),
  client_timestamp TEXT,
  process TEXT NOT NULL DEFAULT 'PKG',
  site TEXT,
  line TEXT,
  section TEXT,
  anode_cathode TEXT,
  unit TEXT,
  assy TEXT,
  change_time TEXT,
  changed_by TEXT,
  param TEXT,
  previous_value TEXT,
  new_value TEXT,
  reason TEXT
);

CREATE TABLE IF NOT EXISTS downtimes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  server_timestamp TEXT NOT NULL DEFAULT (datetime('now')),
  client_timestamp TEXT,
  process TEXT NOT NULL DEFAULT 'PKG',
  site TEXT,
  line TEXT,
  section TEXT,
  anode_cathode TEXT,
  unit TEXT,
  assy TEXT,
  type TEXT,
  occurrence_time TEXT,
  recovery_time TEXT,
  duration_minutes INTEGER,
  technician TEXT,
  symptom TEXT,
  cause TEXT,
  countermeasure TEXT
);

CREATE INDEX IF NOT EXISTS idx_para_server_timestamp ON para_changes(server_timestamp);
CREATE INDEX IF NOT EXISTS idx_para_process ON para_changes(process);
CREATE INDEX IF NOT EXISTS idx_para_section ON para_changes(section);
CREATE INDEX IF NOT EXISTS idx_para_line ON para_changes(line);
CREATE INDEX IF NOT EXISTS idx_dt_server_timestamp ON downtimes(server_timestamp);
CREATE INDEX IF NOT EXISTS idx_dt_process ON downtimes(process);
CREATE INDEX IF NOT EXISTS idx_dt_section ON downtimes(section);
CREATE INDEX IF NOT EXISTS idx_dt_line ON downtimes(line);
CREATE INDEX IF NOT EXISTS idx_dt_type ON downtimes(type);
CREATE INDEX IF NOT EXISTS idx_para_change_time ON para_changes(change_time);  -- /rows reads by date
CREATE INDEX IF NOT EXISTS idx_dt_occurrence_time ON downtimes(occurrence_time);  -- /rows reads by date

-- 파손 부품 기록 (damaged parts, the PKG form's third tab)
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
