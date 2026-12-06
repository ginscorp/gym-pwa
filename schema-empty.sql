PRAGMA foreign_keys = ON;

CREATE TABLE sessions (
  session_id TEXT PRIMARY KEY,
  local_date TEXT NOT NULL,
  local_start_time TEXT NOT NULL,
  timezone TEXT NOT NULL,
  country TEXT NOT NULL,
  source TEXT NOT NULL,
  comment TEXT
);

CREATE TABLE exercises (
  exercise_id TEXT PRIMARY KEY,
  exercise_name_en TEXT NOT NULL,
  exercise_name_ru TEXT NOT NULL,
  muscle_group TEXT NOT NULL,
  equipment_type TEXT NOT NULL,
  default_variant TEXT,
  weight_rule TEXT NOT NULL,
  is_active INTEGER NOT NULL CHECK (is_active IN (0, 1))
);

CREATE TABLE workout_sets (
  set_id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL REFERENCES sessions(session_id),
  local_date TEXT NOT NULL,
  local_time TEXT NOT NULL,
  local_datetime TEXT NOT NULL,
  timezone TEXT NOT NULL,
  exercise_id TEXT NOT NULL REFERENCES exercises(exercise_id),
  set_number INTEGER,
  weight_input_kg REAL,
  weight_effective_kg REAL,
  reps INTEGER,
  volume_kg REAL,
  estimated_1rm_kg REAL,
  comment TEXT
);

CREATE TABLE source_mapping_audit (
  set_id TEXT PRIMARY KEY REFERENCES workout_sets(set_id),
  session_id TEXT NOT NULL REFERENCES sessions(session_id),
  source_session_id TEXT,
  source_exercise_id TEXT,
  source_fpe_id TEXT,
  source_variant_id TEXT,
  source_setting_id TEXT,
  source_row_id TEXT,
  source_uuid TEXT,
  source_exercise_name TEXT,
  source_canonical_exercise_name TEXT,
  source_comment TEXT
);

CREATE INDEX idx_sessions_local_date ON sessions(local_date);
CREATE INDEX idx_workout_sets_session ON workout_sets(session_id);
CREATE INDEX idx_workout_sets_date ON workout_sets(local_date);
CREATE INDEX idx_workout_sets_exercise ON workout_sets(exercise_id);
CREATE INDEX idx_audit_source_session
  ON source_mapping_audit(source_session_id);
CREATE INDEX idx_audit_source_fpe
  ON source_mapping_audit(source_fpe_id);
CREATE INDEX idx_audit_source_uuid
  ON source_mapping_audit(source_uuid);
