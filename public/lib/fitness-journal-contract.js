import { ARCHIVE_SOURCES } from "./fitness-archive-contract.js";
import { SESSION_ID } from "./entity-contract.js";

const columns = ["id","source","day","sessionId","program","ordinal","exercise","family","equipment",
  "weight","reps","note","verifiedKg","verifiedVolume"];

export function validFitnessJournalRows(rows) {
  if (!Array.isArray(rows) || rows.length === 0 || rows.length > 10000) return false;
  const ids = new Set();
  return rows.every(row => {
    if (!row || Object.keys(row).length !== columns.length || !columns.every(key=>Object.hasOwn(row,key)) ||
        !Object.hasOwn(ARCHIVE_SOURCES,row.source) || typeof row.id !== "string") return false;
    const prefix = ARCHIVE_SOURCES[row.source].prefix + ":";
    if (!row.id.startsWith(prefix) || !/^[1-9]\d*$/.test(row.id.slice(prefix.length)) || ids.has(row.id)) return false;
    if (typeof row.day !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(row.day)) return false;
    const date = new Date(row.day+"T00:00:00Z");
    if (Number.isNaN(+date) || date.toISOString().slice(0,10) !== row.day) return false;
    if (!(row.sessionId === null || typeof row.sessionId === "string" && SESSION_ID.test(row.sessionId)) ||
        !Number.isSafeInteger(row.ordinal) || row.ordinal < 1) return false;
    if (![row.exercise,row.family,row.equipment].every(v=>typeof v==="string" && v.trim()) ||
        ![row.program,row.weight,row.reps,row.note].every(v=>v===null || typeof v==="string")) return false;
    if (!(row.verifiedKg===null && row.verifiedVolume===null ||
        row.source==="modern" && [row.verifiedKg,row.verifiedVolume].every(v=>Number.isFinite(v) && v>0))) return false;
    ids.add(row.id);
    return true;
  });
}
