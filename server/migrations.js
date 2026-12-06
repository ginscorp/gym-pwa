export function migrateSync(db, { activateV2 = false } = {}) {
  db.exec("BEGIN IMMEDIATE");
  try {
    db.exec(`CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL)`);
    const applied = db.prepare("SELECT 1 FROM schema_migrations WHERE version=?");
    const record = db.prepare("INSERT INTO schema_migrations VALUES (?,?)");
    if (!applied.get(1)) {
      for (const table of ["sessions","workout_sets","app_settings","deleted_sessions","deleted_sets"]) {
        if (!db.prepare(`PRAGMA table_info(${table})`).all().some(row => row.name === "rev")) {
          db.exec(`ALTER TABLE ${table} ADD COLUMN rev INTEGER NOT NULL DEFAULT 1 CHECK (rev>=1)`);
        }
      }
      db.exec(`
        CREATE TABLE IF NOT EXISTS sync_metadata (
          id INTEGER PRIMARY KEY CHECK (id=1), dataset_rev INTEGER NOT NULL
        );
        INSERT OR IGNORE INTO sync_metadata VALUES (1,0);
        CREATE TABLE IF NOT EXISTS sync_receipts (
          op_id TEXT PRIMARY KEY, request_hash TEXT NOT NULL, result_json TEXT NOT NULL, committed_at TEXT NOT NULL
        );
      `);
      record.run(1, new Date().toISOString());
    }
    if (!applied.get(2)) {
      db.exec("ALTER TABLE sync_metadata ADD COLUMN v2_activated INTEGER NOT NULL DEFAULT 0 CHECK (v2_activated IN (0,1))");
      // Earlier v2 candidates may already have accepted operations.
      db.exec("UPDATE sync_metadata SET v2_activated=1 WHERE EXISTS (SELECT 1 FROM sync_receipts)");
      record.run(2, new Date().toISOString());
    }
    if (activateV2) db.exec("UPDATE sync_metadata SET v2_activated=1 WHERE v2_activated=0");
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}
