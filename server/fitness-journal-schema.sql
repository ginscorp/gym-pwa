CREATE TABLE fitness_point_journal (
  owner TEXT NOT NULL,
  id TEXT NOT NULL,
  session_id TEXT REFERENCES sessions(session_id) ON DELETE SET NULL,
  program TEXT,
  original_order INTEGER NOT NULL CHECK (original_order > 0),
  exercise TEXT NOT NULL,
  family TEXT NOT NULL,
  equipment TEXT NOT NULL,
  raw_weight TEXT,
  raw_reps TEXT,
  raw_note TEXT,
  verified_kg REAL CHECK (verified_kg > 0),
  verified_volume REAL CHECK (verified_volume > 0),
  CHECK ((verified_kg IS NULL) = (verified_volume IS NULL)),
  CHECK (verified_kg IS NULL OR session_id IS NOT NULL OR id GLOB 'fitness-point-modern-2023-2026-log-v1:*'),
  PRIMARY KEY (owner,id),
  FOREIGN KEY (owner,id) REFERENCES fitness_point_archive(owner,id)
) WITHOUT ROWID
