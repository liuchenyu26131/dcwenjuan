PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS households (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  receipt TEXT NOT NULL UNIQUE,
  household_key TEXT NOT NULL UNIQUE,
  phase TEXT NOT NULL CHECK (phase IN ('一期', '二期')),
  building INTEGER NOT NULL CHECK (building BETWEEN 1 AND 50),
  floor INTEGER NOT NULL CHECK (floor BETWEEN 1 AND 20),
  room_suffix TEXT NOT NULL CHECK (room_suffix IN ('01','02','03','04','05','06','07','08')),
  room_number TEXT NOT NULL,
  certificate_area REAL NOT NULL CHECK (certificate_area > 0),
  participant_name TEXT NOT NULL,
  participant_capacity TEXT NOT NULL CHECK (participant_capacity IN (
    '业主本人',
    '共有权人推选代表',
    '单位业主授权代表',
    '业主书面委托代理人'
  )),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'verified')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_households_phase_building
  ON households (phase, building, status);

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

INSERT OR IGNORE INTO settings (key, value, updated_at)
VALUES ('eligible_total', '0', datetime('now'));
