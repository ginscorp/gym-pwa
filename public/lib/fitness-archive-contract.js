export const ARCHIVE_REASONS = Object.freeze({
  held_movement: "Требует подтверждения упражнения и оборудования",
  held_boundary: "Требует подтверждения границ тренировки",
  held_native_note: "Требует разбора исходной пометки",
  held_mapping: "Требует подтверждения соответствия или учёта веса",
  excluded_archive: "В источнике есть явная отметка об исключении"
});

export const ARCHIVE_SOURCES = Object.freeze({
  legacy: { title:"История тренировок 2014–2018", prefix:"fitness-point-legacy-2014-2018-log-v1" },
  modern: { title:"История тренировок 2023–2026", prefix:"fitness-point-modern-2023-2026-log-v1" }
});

export const validArchiveVersion = value => typeof value === "string" && /^[a-f0-9]{64}$/.test(value);

export function validArchiveRows(rows) {
  if (!Array.isArray(rows) || rows.length > 10000) return false;
  const ids = new Set();
  return rows.every(row=>{
    if (!row || !Object.hasOwn(ARCHIVE_SOURCES,row.source) || !Object.hasOwn(ARCHIVE_REASONS,row.status)) return false;
    const modernStatus = ["held_mapping","excluded_archive"].includes(row.status);
    if ((row.source==="modern")!==modernStatus) return false;
    if (typeof row.day !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(row.day)) return false;
    const day = new Date(row.day+"T00:00:00Z");
    if (Number.isNaN(+day) || day.toISOString().slice(0,10)!==row.day) return false;
    if (row.status==="excluded_archive") return Object.keys(row).length===3 &&
      ["source","day","status"].every(key=>Object.hasOwn(row,key));
    const prefix = ARCHIVE_SOURCES[row.source].prefix + ":";
    if (typeof row.id !== "string" || !row.id.startsWith(prefix) || !/^[1-9][0-9]*$/.test(row.id.slice(prefix.length)) || ids.has(row.id)) return false;
    const allowed = ["id","source","day","status","exercise","weight","reps","note"];
    if (Object.keys(row).length !== allowed.length || !allowed.every(key=>Object.hasOwn(row,key))) return false;
    if (![row.exercise,row.weight,row.reps,row.note].every(value=>value===null || typeof value==="string")) return false;
    ids.add(row.id);
    return true;
  });
}
