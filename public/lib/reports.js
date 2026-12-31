import { uiText, inEnglish } from "./ui-language.js";
import { exerciseNoteFromComment } from "./workout-data.js?v=27";
import { journalCoverage, rowsForPeriod } from "./fitness-journal.js";
import { compareRecordedSets, numberedExerciseSets } from "./set-order.js";
import { catalogExerciseDisplay, withExerciseNames } from "../config/exercise-names.js";
import { archivalEvidenceAvailable, classifyWarmups, fitnessPointCoverage, isLegacyFitnessPoint, workingSets } from "./working-sets.js";
import { compareSessions } from "./entity-contract.js";
import { summarizeRange, groupSessionSets, sessionDuration, daysInclusive, recordedStrengthBasis, setStrengthEstimate } from './analytics.js?v=28';
import { catalogExerciseId, statisticsExerciseId, exerciseInputWeightFor } from '../config/training-config.js?v=27';
import { calendarMonthRanges, weekActivity } from './presentation.js?v=2';

export const REPORT_PREFIX = 'training_report_v1_';
export const REPORT_VERSION = 1;
const number = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 1 });
const dayMs = 86400000;
// Persist the original report wording in both locales. Localise only the view and new exports.
function storedPlural(n, one, few, many) { const mod = Math.abs(n) % 100; return mod >= 11 && mod <= 14 ? many : mod % 10 === 1 ? one : mod % 10 >= 2 && mod % 10 <= 4 ? few : many; }
const storedWorkouts = n => `${n} ${storedPlural(n, 'тренировка', 'тренировки', 'тренировок')}`;
const storedSets = n => `${n} ${storedPlural(n, 'подход', 'подхода', 'подходов')}`;
export function plural(n, one, few, many) { if(inEnglish()) return Math.abs(n)===1?one:many; const mod = Math.abs(n) % 100; return mod >= 11 && mod <= 14 ? many : mod % 10 === 1 ? one : mod % 10 >= 2 && mod % 10 <= 4 ? few : many; }
export const workoutsText = n => `${n} ${plural(n, uiText("тренировка", "workout"), uiText("тренировки", "workouts"), uiText("тренировок", "workouts"))}`;
export const setsText = n => `${n} ${plural(n, uiText("подход", "set"), uiText("подхода", "sets"), uiText("подходов", "sets"))}`;
export const shiftDate = (date, days) => new Date(Date.parse(`${date}T12:00:00Z`) + days * dayMs).toISOString().slice(0, 10);
export const inRange = (date, range) => date >= range.startDate && date <= range.endDate;

export function validateRange(range, today) {
  const valid = (date) => /^\d{4}-\d{2}-\d{2}$/.test(date || '') && Number.isFinite(Date.parse(`${date}T12:00:00Z`)) && new Date(`${date}T12:00:00Z`).toISOString().slice(0, 10) === date;
  if (!valid(range.startDate) || !valid(range.endDate) || range.startDate > range.endDate || range.endDate > today) throw new Error(uiText("Укажите корректные даты: начало не позже конца, конец не позже сегодня.", "Choose valid dates. Start must be before or on the end date, end no later than today."));
  return range;
}

export function equalPreviousRange(range) {
  return { startDate: shiftDate(range.startDate, -daysInclusive(range.startDate, range.endDate)), endDate: shiftDate(range.startDate, -1) };
}

export function monthComparisonRanges(today, mode = 'elapsed') {
  const ranges = calendarMonthRanges(today);
  if (mode === 'elapsed') {
    const days = Math.min(Number(today.slice(8)), Number(ranges.previous.endDate.slice(8)));
    ranges.current.endDate = shiftDate(ranges.current.startDate, days - 1);
    ranges.previous.endDate = shiftDate(ranges.previous.startDate, days - 1);
  }
  return ranges;
}

export function completedData(state) {
  const sessions = state.sessions.filter(s => s.session_id !== state.currentWorkout?.session_id);
  const ids = new Set(sessions.map(s => s.session_id));
  return { sessions, sets: state.sets.filter(s => ids.has(s.session_id)) };
}

export function weeklyGoal(sessions, today, target) {
  const week = weekActivity(today, sessions);
  const count = week.filter(d => !d.future).reduce((n, d) => n + d.sessions.length, 0);
  const value = Number(target);
  const valid = Number.isInteger(value) && value >= 1 && value <= 14;
  return { count, target: valid ? value : null, percent: valid ? Math.min(100, Math.round(count / value * 100)) : 0, startDate: week[0].date };
}

// Compare measured effective weights at exactly the same repetition count.
// The first observation is a baseline, and records within one session are combined.
export function personalRecords(sessions, sets, range) {
  const baseline = new Map();
  const records = [];
  const bySession = groupSessionSets(sets);
  const ordered = [...sessions].filter(s => s.local_date <= range.endDate).sort(compareSessions);
  for (const [sequence, session] of ordered.entries()) {
    const admission = fitnessPointCoverage(session)?.admittedAt ?? '';
    const best = new Map();
    for (const set of bySession.get(session.session_id) || []) {
      if (set.exercise_id === 'ex_other_unclassified') continue;
      const weight = Number(set.weight_effective_kg), reps = Number(set.reps);
      if (!Number.isFinite(weight) || weight <= 0 || !Number.isInteger(reps) || reps < 1) continue;
      const key = `${statisticsExerciseId(set.exercise_id)}:${reps}`;
      if (!best.has(key) || weight > Number(best.get(key).weight_effective_kg)) best.set(key, set);
    }
    for (const [key, set] of best) {
      if (!baseline.has(key)) baseline.set(key, new Map());
      const byAdmission = baseline.get(key);
      let previous;
      for (const [stamp, result] of byAdmission) {
        if (!archivalEvidenceAvailable(stamp, session.local_date, admission)) continue;
        if (!previous || result.weight > previous.weight ||
            (result.weight === previous.weight && result.sequence < previous.sequence)) previous = result;
      }
      const weight = Number(set.weight_effective_kg);
      if (previous && weight > previous.weight && inRange(session.local_date, range)) records.push({ exerciseId: statisticsExerciseId(set.exercise_id), reps: Number(set.reps), weight, previousWeight: previous.weight, previousSessionId: previous.sessionId, previousSetId: previous.setId, sessionId: session.session_id, setId: set.set_id, date: session.local_date });
      const priorInBatch = byAdmission.get(admission);
      if (!priorInBatch || weight > priorInBatch.weight) {
        byAdmission.set(admission, {weight, sequence, sessionId: session.session_id, setId: set.set_id});
      }
    }
  }
  return records.reverse();
}

export function repeatPlan(sessionId, sets, exercises) {
  const allowed = new Set(exercises.map(e => statisticsExerciseId(e.exercise_id)));
  const ordered = sets.filter(s => s.session_id === sessionId && allowed.has(statisticsExerciseId(s.exercise_id))).sort(compareRecordedSets);
  const exerciseIds = [...new Set(ordered.map(s => statisticsExerciseId(s.exercise_id)))];
  const inputs = Object.fromEntries(exerciseIds.map(id => {
    const first = ordered.find(s => statisticsExerciseId(s.exercise_id) === id);
    const notes = exerciseNoteFromComment(first.comment);
    return [id, { weight: exerciseInputWeightFor(first, id), reps: Number(first.reps), ...(notes ? {notes} : {}) }];
  }));
  return { exerciseIds, inputs };
}

export function buildReport(state, { range, sessionId = null, title = 'Отчёт о тренировках', comment = '', createdAt = new Date().toISOString(), id = null, includeWarmupsInRecords = false, overviewOnly = false }) {
  const data = completedData(state);
  const selected = data.sessions.filter(s => inRange(s.local_date, range) && (!sessionId || s.session_id === sessionId));
  const ids = new Set(selected.map(s => s.session_id));
  const sets = data.sets.filter(s => ids.has(s.session_id)).sort(compareRecordedSets);
  const legacyIds = new Set(data.sessions.filter(isLegacyFitnessPoint).map(s => s.session_id));
  const legacyOnly = selected.length > 0 && selected.every(isLegacyFitnessPoint);
  const legacyPresent = selected.some(isLegacyFitnessPoint);
  const summary = summarizeRange(selected, sets, range);
  const historicalRows = rowsForPeriod(state.fitnessJournalRows || [],range,sessionId)
    .filter(row=>row.sessionId!==state.currentWorkout?.session_id);
  const historicalCoverage = journalCoverage(historicalRows,summary.sets);
  const warmups = classifyWarmups(state.sets, state.sessions);
  const work = workingSets(sets.filter(s => !legacyIds.has(s.session_id)), warmups);
  const recordSets = includeWarmupsInRecords ? data.sets : workingSets(data.sets, warmups);
  const workSummary = {
    sets: work.length,
    volume: work.reduce((sum, row) => sum + (Number(row.volume_kg) || 0), 0)
  };
  const previousRange = equalPreviousRange(range);
  const comparisonSessions = data.sessions.filter(s => isLegacyFitnessPoint(s) === legacyOnly);
  const minimumDate = comparisonSessions.map(s => s.local_date).sort()[0];
  const previousKnown = !sessionId && Boolean(minimumDate && minimumDate <= previousRange.startDate);
  const previous = previousKnown ? summarizeRange(comparisonSessions, data.sets.filter(s => legacyIds.has(s.session_id) === legacyOnly), previousRange) : null;
  const byExercise = new Map();
  for (const set of sets) {
    const id = statisticsExerciseId(set.exercise_id);
    if (!byExercise.has(id)) byExercise.set(id, []);
    byExercise.get(id).push(set);
  }
  const exercises = state.exercises.filter(e => byExercise.has(e.exercise_id)).map(e => {
    const rows = byExercise.get(e.exercise_id);
    const exerciseWork = workingSets(rows.filter(s => !legacyIds.has(s.session_id)), warmups);
    const metricsRows = includeWarmupsInRecords ? rows : exerciseWork;
    const best = metricsRows.reduce((leader, set) => {
      const value = setStrengthEstimate(set);
      return value !== null && (!leader || value > leader.value) ? {set, value} : leader;
    }, null);
    return { id: e.exercise_id, name: e.exercise_name_ru, sets: rows.length, ...(rows.every(s => legacyIds.has(s.session_id)) ? { legacyOnly: true } : {}), workSets: exerciseWork.length,
      workVolume: exerciseWork.reduce((sum, row) => sum + (Number(row.volume_kg) || 0), 0), volume: rows.reduce((n,s) => n + (Number(s.volume_kg) || 0), 0), bestWeight: Math.max(0, ...metricsRows.map(s => Number(s.weight_effective_kg) || 0)), e1rm: best?.value ?? null, e1rmBasis: best ? recordedStrengthBasis(best.set.exercise_id) : "" };
  });
  const records = personalRecords(data.sessions, recordSets, range).filter(r => ids.has(r.sessionId));
  const insight = (text, source = {}) => ({ text, ...source });
  const insights = [insight(selected.length ? `За период: ${storedWorkouts(selected.length)} и ${storedSets(sets.length)}.` : 'За выбранный период завершённых тренировок нет.', { kind: 'sessions' })];
  if (legacyPresent) {
    insights.push(insight("Архив 2014–2018 показан по исходным датам. Его вес, объём и длительность не участвуют в подтверждённых итогах.", { kind: 'sessions' }));
  }
  if (sets.length && !legacyOnly) {
    insights.push(insight(`Рабочие подходы · оценка: ${workSummary.sets} из ${sets.length}. Рабочий объём: ${number.format(workSummary.volume)} кг.`, { kind: 'sessions' }));
  }
  if (previous) {
    const delta = summary.workouts - previous.workouts;
    insights.push(insight(`По сравнению с предыдущими ${daysInclusive(range.startDate, range.endDate)} днями: ${delta > 0 ? '+' : ''}${storedWorkouts(delta)}.`, { kind: 'previous' }));
  } else if (!sessionId) insights.push(insight('Для сравнения с предыдущим равным периодом истории пока недостаточно.', { kind: 'sessions' }));
  if (records.length) {
    const record = records[0];
    insights.push(insight(recordInsight(record, exercises), { kind: 'record', sessionId: record.sessionId, setId: record.setId }));
  } else if (sets.length) insights.push(insight('Новых рекордов веса при том же количестве повторений в этом периоде нет. Первый результат используется как исходная отметка.', { kind: 'records' }));
  if (!sessionId && selected.length) {
    // Count intersected calendar weeks, including those without a workout.
    const weekStarts = new Set();
    for (let day = range.startDate; day <= range.endDate; day = shiftDate(day, 7)) weekStarts.add(weekActivity(day, [])[0].date);
    weekStarts.add(weekActivity(range.endDate, [])[0].date);
    insights.push(insight(`Тренировки отмечены в ${summary.activeWeeks} из ${weekStarts.size} календарных недель периода; крайние недели могут быть неполными.`, { kind: 'sessions' }));
  }
  if (summary.durationWorkouts < summary.workouts || summary.estimatedDurationWorkouts) insights.push(insight(`Время известно для ${summary.durationWorkouts} из ${summary.workouts} тренировок; у ${summary.estimatedDurationWorkouts} оно приблизительное.`, { kind: 'sessions' }));
  // Analytics needs insights and records only. Leave saved reports and exports complete.
  if (overviewOnly) return { exercises, records, insights };
  const setsBySession = groupSessionSets(sets);
  const sessionExercises = new Map();
  for (const set of sets) {
    const key = set.session_id + "/" + statisticsExerciseId(set.exercise_id);
    if (!sessionExercises.has(key)) sessionExercises.set(key, []);
    sessionExercises.get(key).push(set);
  }
  const sequences = new Map();
  for (const rows of sessionExercises.values()) {
    for (const {set, sequence} of numberedExerciseSets(rows)) {
      if (sequence !== null) sequences.set(set.set_id, sequence);
    }
  }
  return {
    version: REPORT_VERSION, id, title, comment: String(comment).slice(0, 2000), createdAt, range: { ...range }, sessionId,
    summary, workSummary: legacyOnly ? null : workSummary, previousRange, previous, exercises, records, insights,
    ...(legacyOnly ? { legacyOnly: true } : {}),
    ...(historicalCoverage ? {historicalCoverage} : {}),
    previousSessions: previousKnown ? comparisonSessions.filter(s => inRange(s.local_date, previousRange)).map(s => ({ id:s.session_id, date:s.local_date, time:s.local_start_time })) : [],
    sessions: selected.map(s => ({ id: s.session_id, date: s.local_date, time: s.local_start_time, duration: sessionDuration(s, setsBySession.get(s.session_id) || []), comment: s.comment || '', ...(legacyIds.has(s.session_id) ? { legacy: true } : {}), volume: (setsBySession.get(s.session_id) || []).reduce((n,row) => n + (Number(row.volume_kg) || 0), 0) })).sort((a,b) => `${a.date} ${a.time} ${a.id}`.localeCompare(`${b.date} ${b.time} ${b.id}`)),
    // Compact immutable rows: session, exercise, set number, entered/effective kg, reps, volume, note.
    rows: sets.map(s => [s.session_id, statisticsExerciseId(s.exercise_id), s.set_number, s.weight_input_kg, s.weight_effective_kg, s.reps, s.volume_kg, s.comment || '', ...(sequences.has(s.set_id) ? [sequences.get(s.set_id)] : [])])
  };
}

function recordInsight(record, exercises) {
  const name = exercises.find(e => e.id === record.exerciseId)?.name || record.exerciseId;
  return `${name}: ${number.format(record.weight)} кг × ${record.reps}; прежний лучший вес на столько же повторений — ${number.format(record.previousWeight)} кг.`;
}

export function catalogReportSnapshot(report) {
  const exercises = report.exercises.map(exercise => {
    const label = { exercise_id: exercise.id, exercise_name_ru: exercise.name };
    const renamed = statisticsExerciseId(exercise.id) === catalogExerciseId(exercise.id)
      ? catalogExerciseDisplay(label)
      : withExerciseNames(label);
    return { ...exercise, name: renamed.exercise_name_ru };
  });
  const byRecord = new Map(report.records.map(record => [record.setId, record]));
  const insights = report.insights.map(insight => {
    const record = insight.kind === "record" && byRecord.get(insight.setId);
    return record ? { ...insight, text: recordInsight(record, exercises) } : insight;
  });
  return { ...report, exercises, insights };
}

export function reportCsv(report) {
  const names = new Map(report.exercises.map(e => [e.id, e.name]));
  const sessions = new Map(report.sessions.map(s => [s.id,s]));
  const escape = value => {
    let text = String(value ?? '');
    if (/^[\s]*[=+@-]/.test(text)) text = `'${text}`;
    return `"${text.replaceAll('"', '""')}"`;
  };
  const rows = [[uiText("Дата", "Date"),uiText("Тренировка", "Workout"),uiText("Упражнение", "Exercise"),uiText("Подход", "Set"),uiText("Введённый вес, кг", "Entered weight, kg"),uiText("Эффективный вес, кг", "Effective load, kg"),uiText("Повторения", "Reps"),uiText("Объём, кг", "Volume, kg"),uiText("Заметка", "Note"),uiText("Отчёт создан", "Report created"),uiText("Комментарий к отчёту", "Report comment")], ...report.rows.map(r => [sessions.get(r[0])?.date, r[0], names.get(r[1]) || r[1], ...r.slice(2, 8), report.createdAt, report.comment])];
  return '\uFEFF' + rows.map(row => row.map(escape).join(';')).join('\r\n');
}

export function operationBatches(operations, limit = 700000) {
  const batches = []; let batch = [], size = 32;
  for (const operation of operations) {
    const bytes = new TextEncoder().encode(JSON.stringify(operation)).length + 1;
    if (bytes + 32 > limit) throw new Error(uiText("Запись слишком большая для синхронизации.", "Entry too large to sync."));
    if (size + bytes > limit) { batches.push(batch); batch = []; size = 32; }
    batch.push(operation); size += bytes;
  }
  if (batch.length) batches.push(batch);
  return batches;
}
