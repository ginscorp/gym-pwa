import { uiText } from "./ui-language.js";
import { createFitnessArchive } from "./fitness-archive.js";
import { validFitnessJournalRows } from "./fitness-journal-contract.js";

export function validHistoricalTiming(timing) {
  if (timing === undefined) return true;
  if (!Array.isArray(timing) || timing.length > 10000) return false;
  const seen = new Set();
  return timing.every(r => {
    if (!r || !Number.isSafeInteger(r.seconds) || r.seconds < 1 || r.seconds > 86400) return false;
    const valid = value => typeof value === "string" && value.length > 0 && value.length <= 256;
    const key = r.setId === null && valid(r.journalId) ? "j:" + r.journalId
      : r.journalId === null && valid(r.setId) ? "s:" + r.setId : null;
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export function historicalTimingText(seconds) {
  if (!Number.isSafeInteger(seconds) || seconds < 1 || seconds > 86400) return "";
  const pad = n => String(n).padStart(2,"0");
  const mmss = pad(Math.floor(seconds / 60) % 60) + ":" + pad(seconds % 60);
  return seconds < 3600 ? mmss : Math.floor(seconds / 3600) + ":" + mmss;
}

export function createFitnessJournal(request, changed, lookupVersion) {
  const archive = createFitnessArchive(request, changed, {
    cacheKey: "fitness_journal_offline_v1",
    readPath: "/api/v2/fitness-journal",
    validateRows: validFitnessJournalRows,
    validateExtra: payload => validHistoricalTiming(payload.timing),
    lookupVersion,
  });
  let previous, entries = new Map();
  return Object.assign(archive, {
    historicalSeconds(kind,id) {
      const current = archive.payload;
      if (current !== previous) {
        previous = current;
        entries = new Map((current?.timing || []).map(r=>[r.setId === null ? "j:"+r.journalId : "s:"+r.setId,r.seconds]));
      }
      return entries.get(kind + ":" + id);
    },
  });
}

export function rowsForPeriod(rows, range, sessionId = null) {
  return rows.filter(row => row.day >= range.startDate && row.day <= range.endDate &&
    (!sessionId || row.sessionId === sessionId));
}

// These are the audited legacy activity families, not a guess from the logged weight or name.
const cardioFamilies = new Set(["Горизонтальный велотренажёр","Плавание","Эллиптический тренажёр"]);

export function isFitnessCardio(row) {
  return row.source === "legacy" && cardioFamilies.has(row.family);
}

export function fitnessJournalCounts(rows, ordinary = 0) {
  const cardio = rows.filter(isFitnessCardio).length;
  const total = ordinary + rows.length;
  return {total,strength:total-cardio,cardio};
}

export function journalCoverage(rows, ordinaryCount) {
  if (!rows.length) return null;
  const counts = fitnessJournalCounts(rows,ordinaryCount);
  const unlinked = rows.filter(row => !row.sessionId);
  const known = rows.filter(row => !isFitnessCardio(row) && Number.isFinite(row.verifiedVolume));
  return {
    entries: rows.length,
    ...counts,
    linked: rows.length - unlinked.length,
    unlinked: unlinked.length,
    daysWithoutSession: new Set(unlinked.map(row=>row.day)).size,
    knownLoad: known.length,
    unknownLoad: rows.length - counts.cardio - known.length,
    verifiedVolume: known.reduce((total,row)=>total+row.verifiedVolume,0),
  };
}

export function coverageForDisplay(coverage, returned) {
  if (!coverage || !returned) return coverage;
  const included = Math.min(coverage.total, coverage.included + returned);
  return {...coverage,included,complete:included===coverage.total};
}

export function monthsWithJournal(months, rows) {
  if (!rows.length) return months;
  const result = new Map(months.map(month=>[month.month,{...month,fitnessRows:[]}]));
  for (const row of rows) {
    const key=row.day.slice(0,7);
    if (!result.has(key)) result.set(key,{month:key,sessions:[],sets:0,workouts:0,
      volume:0,durationWorkouts:0,estimatedDurationWorkouts:0,fitnessRows:[]});
    result.get(key).fitnessRows.push(row);
  }
  return [...result.values()].sort((a,b)=>b.month.localeCompare(a.month));
}

export function dayOnlyGroups(rows, includeDate = true) {
  const groups=new Map();
  for (const row of rows) {
    const key=JSON.stringify([row.day,includeDate ? null : row.program]);
    if (!groups.has(key)) groups.set(key,{day:row.day,program:row.program,rows:[]});
    groups.get(key).rows.push(row);
  }
  return [...groups.values()];
}

export function fitnessRowMarkup(row, esc, number, getTime) {
  const cardio = isFitnessCardio(row);
  const attribute = row.verifiedVolume === null ? "unknown" : "verified";
  const field=(label,value)=>value == null || value === "" ? "" : `<div><dt>${label}</dt><dd>${esc(value)}</dd></div>`;
  return `<li class="fitness-journal-row" ${cardio ? 'data-fitness-kind="cardio"' : `data-fitness-load="${attribute}"`}>
    <strong>${esc(row.exercise)}</strong>
    <small>${cardio ? uiText("Кардио", "Cardio") : esc(row.equipment)}</small>
    <dl>${field(uiText("Число в графе веса", "Recorded weight value"),row.weight)}${field(uiText("Повторы в источнике", "Recorded reps"),row.reps)}${field(uiText("Время в записи", "Recorded time"),historicalTimingText(getTime?.(row.id)))}</dl>
    ${cardio ? "" : row.verifiedKg === null ? uiText("<span class=\"small subtle\">База нагрузки не подтверждена</span>", "<span class=\"small subtle\">Load basis unverified</span>") :
      `<span class="small subtle">${uiText("Подтверждено", "Verified")}: ${number(row.verifiedKg)} ${uiText("кг · объём", "kg · volume")} ${number(row.verifiedVolume)} ${uiText("кг", "kg")}</span>`}
    ${row.note?.trim() ? `<p class="small fitness-journal-note">${esc(row.note)}</p>` : ""}
  </li>`;
}

export function fitnessRowsMarkup(rows, esc, number, getTime) {
  return `<ul class="fitness-journal-rows">${rows.map(row=>fitnessRowMarkup(row,esc,number,getTime)).join("")}</ul>`;
}
