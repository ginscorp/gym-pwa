import { createHash } from "node:crypto";
import { validFitnessJournalRows } from "../public/lib/fitness-journal-contract.js";

export function createFitnessJournalReader(db, owner, readReplicaRevision) {
  if (owner === null) return () => null;
  if (!/^[A-Za-z0-9._-]{1,80}$/.test(owner || "")) throw Error("Fitness Point journal requires its authenticated owner");
  const tables = db.prepare("SELECT count(*) AS n FROM sqlite_schema WHERE type='table' AND name IN ('fitness_point_archive','fitness_point_journal')");
  const dataVersion = db.prepare("PRAGMA data_version");
  const localChanges = db.prepare("SELECT total_changes() AS n");
  let previous;
  let payload = null;
  return principal => {
    if (principal !== owner) return null;
    const fresh = readReplicaRevision ? readReplicaRevision() : dataVersion.get().data_version + "/" + localChanges.get().n;
    if (previous === fresh) return payload;
    db.exec("BEGIN DEFERRED");
    try {
      payload = null;
      if (tables.get().n === 2) {
        const archived = db.prepare("SELECT count(*) AS n FROM fitness_point_archive WHERE owner=?").get(owner).n;
        const projected = db.prepare("SELECT count(*) AS n FROM fitness_point_journal WHERE owner=?").get(owner).n;
        let collision = true;
        if (archived && archived === projected) {
          const audit = db.prepare("SELECT source_row_id,source_uuid FROM source_mapping_audit").all();
          const native = new Set(audit.map(row=>row.source_row_id));
          const uuids = new Set(audit.map(row=>row.source_uuid?.trim().replaceAll("-","").toLowerCase()));
          collision = db.prepare("SELECT source_row_id,source_uuid FROM fitness_point_archive WHERE owner=?")
            .all(owner).some(row=>native.has(row.source_row_id) || uuids.has(row.source_uuid));
        }
        if (archived && archived === projected && !collision) {
          const rows = db.prepare(`SELECT a.id,a.source,a.day,s.session_id AS sessionId,j.program,
            j.original_order AS ordinal,j.exercise,j.family,j.equipment,j.raw_weight AS weight,
            j.raw_reps AS reps,j.raw_note AS note,j.verified_kg AS verifiedKg,j.verified_volume AS verifiedVolume
          FROM fitness_point_journal j JOIN fitness_point_archive a USING(owner,id)
          LEFT JOIN sessions s ON s.session_id=j.session_id AND s.local_date=a.day
          WHERE a.owner=? ORDER BY a.day DESC,j.program,j.original_order,a.id`).all(owner);
          if (rows.length===archived && validFitnessJournalRows(rows)) {
            const hasTiming = db.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='historical_set_timing'").get();
            const timing = hasTiming ? db.prepare(`SELECT t.set_id AS setId,t.journal_id AS journalId,t.source_clock_seconds AS seconds
              FROM historical_set_timing t
              LEFT JOIN workout_sets w ON w.set_id=t.set_id AND w.local_date=t.day
              LEFT JOIN fitness_point_journal j ON j.owner=t.journal_owner AND j.id=t.journal_id
              LEFT JOIN fitness_point_archive a ON a.owner=j.owner AND a.id=j.id AND a.day=t.day
              WHERE w.set_id IS NOT NULL OR (a.id IS NOT NULL AND j.owner=?)
              ORDER BY t.source_key`).all(owner) : [];
            const version = createHash("sha256").update(JSON.stringify(timing.length ? [owner,rows,timing] : [owner,rows])).digest("hex");
            payload = {version,rows,...(timing.length ? {timing} : {})};
          }
        }
      }
      db.exec("COMMIT");
      previous = fresh;
      return payload;
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  };
}
