CREATE TABLE fitness_point_archive (
  owner TEXT NOT NULL,
  id TEXT NOT NULL,
  source TEXT NOT NULL CHECK (source IN ('legacy','modern')),
  source_row_id TEXT NOT NULL,
  source_uuid TEXT NOT NULL CHECK (length(source_uuid)=32 AND source_uuid NOT GLOB '*[^0-9a-f]*'),
  day TEXT NOT NULL CHECK (length(day)=10),
  status TEXT NOT NULL,
  exercise TEXT,
  weight TEXT,
  reps TEXT,
  note TEXT,
  PRIMARY KEY (owner,id),
  UNIQUE (owner,source,source_row_id),
  UNIQUE (owner,source_uuid),
  CHECK ((source='legacy' AND status IN ('held_movement','held_boundary','held_native_note')) OR
         (source='modern' AND status IN ('held_mapping','excluded_archive'))),
  CHECK (status <> 'excluded_archive' OR (exercise IS NULL AND weight IS NULL AND reps IS NULL AND note IS NULL))
) WITHOUT ROWID;
