import { createHash, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { withExerciseNames } from "../public/config/exercise-names.js";
import { samePullVersion, validPullVersion } from "../public/lib/pull-version.js";

const sources = [
  ["session", "sessions", "session_id"],
  ["set", "workout_sets", "set_id"],
  ["setting", "app_settings", "key"],
  ["exercise", "exercises", "exercise_id"],
  ["session", "deleted_sessions", "session_id"],
  ["set", "deleted_sets", "set_id"]
];
const limit = 2000;
const retainedEvents = 50000;
const catalogCode = createHash("sha256");
for (const file of ["exercise-names", "exercise-library", "training-config"]) {
  catalogCode.update(readFileSync(new URL(`../public/config/${file}.js`, import.meta.url)));
}
const catalogSchema = catalogCode.digest("hex").slice(0, 24);

function installJournal(db) {
  db.exec("BEGIN IMMEDIATE");
  try {
    db.exec(`
      CREATE TABLE IF NOT EXISTS gym_pull_log (
        seq INTEGER PRIMARY KEY AUTOINCREMENT,
        entity TEXT NOT NULL,
        entity_id TEXT NOT NULL,
        event TEXT NOT NULL CHECK (event IN ('upsert','delete','tombstone_removed'))
      );
      CREATE TABLE IF NOT EXISTS gym_pull_head (
        id INTEGER PRIMARY KEY CHECK (id=1),
        seq INTEGER NOT NULL,
        catalog_seq INTEGER NOT NULL,
        floor INTEGER NOT NULL
      );
      INSERT OR IGNORE INTO gym_pull_head VALUES (1,0,0,0);
    `);
    for (const [entity, table, key] of sources) {
      const log = (ref, operation) => `INSERT INTO gym_pull_log(entity, entity_id, event) VALUES ('${entity}', ${ref}."${key}", '${operation}');`;
      const columns = db.prepare(`PRAGMA table_info(${table})`).all();
      const changed = columns.map(({name}) => {
        const column = '"' + name.replaceAll('"','""') + '"';
        return `OLD.${column} IS NOT NEW.${column}`;
      }).join(" OR ");
      for (const [event, ref, condition] of [
        ["INSERT", "NEW", ""], ["DELETE", "OLD", ""],
        ["UPDATE", "NEW", `WHEN ${changed}`]
      ]) {
        const renamed = event === "UPDATE" ?
          `INSERT INTO gym_pull_log(entity, entity_id, event) SELECT '${entity}', OLD."${key}", 'delete' WHERE OLD."${key}" IS NOT NEW."${key}";` : "";
        const operation = table.startsWith("deleted_") ? (event === "DELETE" ? "tombstone_removed" : "delete") :
          (event === "DELETE" ? "delete" : "upsert");
        db.exec(`
          CREATE TRIGGER IF NOT EXISTS gym_pull_v1_${table}_${event}
          AFTER ${event} ON ${table} ${condition} BEGIN
            ${renamed}
            ${log(ref, operation)}
            UPDATE gym_pull_head SET seq=last_insert_rowid()
              ${entity === "exercise" ? ",catalog_seq=last_insert_rowid()" : ""} WHERE id=1;
            UPDATE gym_pull_head SET floor=seq-${retainedEvents} WHERE id=1 AND seq-floor>${retainedEvents + limit};
            DELETE FROM gym_pull_log WHERE seq <= (SELECT floor FROM gym_pull_head WHERE id=1);
          END;
        `);
      }
    }
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

function requireCurrent(expected, current) {
  if (expected === undefined || samePullVersion(expected, current())) return;
  const error = new Error("Перед отправкой требуется получить изменения Gym");
  error.status = 409;
  error.protocolCode = "PULL_REQUIRED";
  throw error;
}

function createVersionPull(db, readCatalog) {
  // Normal writers on this connection advance dataset_rev in their business transaction.
  // data_version covers commits on other connections, including manual edits of the catalog.
  const readDataVersion = db.prepare("PRAGMA main.data_version");
  const readDataset = db.prepare("SELECT dataset_rev FROM sync_metadata WHERE id=1");
  const generation = randomUUID();
  let externalVersion;
  let datasetRevision;
  let catalogHash;
  let cursor = 0;
  let catalogRevision = 0;

  function version() {
    const external = readDataVersion.get().data_version;
    const dataset = readDataset.get().dataset_rev;
    if (external !== externalVersion || dataset !== datasetRevision) cursor++;
    if (external !== externalVersion) {
      const digest = createHash("sha256").update(JSON.stringify(readCatalog())).digest("hex");
      if (digest !== catalogHash) catalogRevision = cursor;
      catalogHash = digest;
    }
    externalVersion = external;
    datasetRevision = dataset;
    return { generation, cursor, dataset_rev:dataset, catalog_rev:catalogRevision, catalog_schema:catalogSchema };
  }

  function snapshot(readSnapshot) {
    for (let attempt = 0; attempt < 3; attempt++) {
      const before = version();
      const body = readSnapshot();
      const after = version();
      // Bracket the SQLite read transaction. A concurrent commit must not label an older body as current.
      if (samePullVersion(before, after) && body.dataset_rev === before.dataset_rev) {
        return { ...body, version:before };
      }
    }
    const error = new Error("Данные Gym изменились во время чтения. Повторите синхронизацию.");
    error.status = 503;
    throw error;
  }

  return { mode:"version", version, snapshot, assertCurrent:expected => requireCurrent(expected, version) };
}

export function createPullFeed(db, { mode, metadata, readCatalog }) {
  if (mode === "version") return createVersionPull(db, readCatalog);
  installJournal(db);
  // An epoch is never read from a backup or reused after a process restart.
  const generation = randomUUID();
  const head = db.prepare("SELECT seq,catalog_seq,floor,dataset_rev FROM gym_pull_head CROSS JOIN sync_metadata WHERE gym_pull_head.id=1 AND sync_metadata.id=1");
  const changesSince = db.prepare("SELECT entity,entity_id FROM gym_pull_log WHERE seq > ? ORDER BY seq LIMIT ?");
  const read = Object.fromEntries(sources.slice(0,4).map(([entity,table,key]) => [
    entity, db.prepare(`SELECT * FROM ${table} WHERE "${key}"=?${entity === "exercise" ? " AND is_active=1 AND exercise_id <> 'ex_triceps_pushdown_ring_handle'" : ""}`)
  ]));
  const tombstones = {
    session: db.prepare("SELECT rev FROM deleted_sessions WHERE session_id=?"),
    set: db.prepare("SELECT rev FROM deleted_sets WHERE set_id=?")
  };
  function version(state = head.get()) {
    if (!state) throw new Error("Gym pull journal is unavailable");
    return { generation, cursor:state.seq, dataset_rev:state.dataset_rev,
      catalog_rev:state.catalog_seq, catalog_schema:catalogSchema };
  }
  function delta(from) {
    db.exec("BEGIN DEFERRED");
    try {
      const state = head.get();
      const to = version(state);
      let body = {kind:"snapshot_required"};
      if (validPullVersion(from) && from.generation === generation && from.catalog_schema === catalogSchema &&
          from.cursor >= state.floor && from.cursor <= to.cursor &&
          from.catalog_rev <= to.catalog_rev && from.dataset_rev <= to.dataset_rev) {
        const events = changesSince.all(from.cursor,limit + 1);
        if (events.length <= limit && (events.length || samePullVersion(from,to))) {
          const unique = new Map(events.map(row => [JSON.stringify([row.entity,row.entity_id]),row]));
          const changes = [...unique.values()].map(({entity,entity_id}) => {
            let record = read[entity].get(entity_id) ?? null;
            const dead = tombstones[entity]?.get(entity_id);
            if (dead) record = null;
            if (record && entity === "setting") record = { key:record.key, value:JSON.parse(record.value_json), rev:record.rev };
            if (record && entity === "exercise") record = withExerciseNames(record);
            return {entity,id:entity_id,record,rev:record?.rev ?? dead?.rev ?? 0};
          });
          body = {kind:"delta", version:to, changes, metadata:metadata()};
        }
      }
      db.exec("COMMIT");
      return body;
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  }
  return {
    mode, version, delta,
    assertCurrent:expected => requireCurrent(expected, version)
  };
}
