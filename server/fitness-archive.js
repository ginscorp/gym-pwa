import { createHash } from "node:crypto";
import { validArchiveRows } from "../public/lib/fitness-archive-contract.js";

export function createFitnessArchiveReader(db, owner) {
  if (owner===null) return () => null;
  if (!/^[A-Za-z0-9._-]{1,80}$/.test(owner || "")) throw new Error("Fitness Point archive requires its authenticated owner");

  const table = db.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='fitness_point_archive'");
  const dataVersion = db.prepare("PRAGMA data_version");
  const audit = db.prepare("SELECT source_row_id,source_uuid FROM source_mapping_audit");
  let checkedVersion;
  let payload;
  return principal => {
    if (principal!==owner) return null;
    const {data_version:latest} = dataVersion.get();
    if (latest===checkedVersion) return payload;
    db.exec("BEGIN DEFERRED");
    try {
      payload=null;
      if (table.get()) {
        const nativeIds=new Set();
        const uuids=new Set();
        for (const row of audit.iterate()) {
          if (row.source_row_id!==null) nativeIds.add(String(row.source_row_id));
          if (row.source_uuid!==null) uuids.add(String(row.source_uuid).trim().replaceAll("-","").toLowerCase());
        }
        const scoped = db.prepare(`SELECT id,source,source_row_id,source_uuid,day,status,exercise,weight,reps,note
          FROM fitness_point_archive WHERE owner=? ORDER BY day DESC,source,id`).all(principal);
        if (scoped.length && !scoped.some(row=>nativeIds.has(row.source_row_id) || uuids.has(row.source_uuid))) {
          const rows = scoped.map(({id,source,day,status,exercise,weight,reps,note})=>status==="excluded_archive"
            ? {source,day,status} : {id,source,day,status,exercise,weight,reps,note});
          if (validArchiveRows(rows)) {
            const version=createHash("sha256").update(JSON.stringify([principal,rows])).digest("hex");
            payload={version,rows};
          }
        }
      }
      db.exec("COMMIT");
      checkedVersion=latest;
      return payload;
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  };
}
