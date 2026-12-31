import { uiText, uiExercise } from "./ui-language.js";
import { isLegacyFitnessPoint } from "./working-sets.js";
import { compareRecordedSets, orderExerciseSets, setIntervalSeconds } from "./set-order.js";
import { exerciseCatalogGroup, statisticsExerciseId } from "../config/training-config.js";
import { compareSessions, normalizeTime } from "./entity-contract.js";

const DAY_MS = 86_400_000;

export const ANALYTICS_PERIODS = [
  { id: "1m", get label() { return uiText("1 мес.", "1 mo"); }, months: 1 },
  { id: "3m", get label() { return uiText("3 мес.", "3 mo"); }, months: 3 },
  { id: "6m", get label() { return uiText("6 мес.", "6 mo"); }, months: 6 },
  { id: "1y", get label() { return uiText("1 год", "1 yr"); }, months: 12 },
  { id: "all", get label() { return uiText("Всё", "All"); }, months: null }
];

function dateValue(localDate) {
  return Date.parse(`${localDate}T00:00:00Z`);
}

function isoDate(value) {
  return new Date(value).toISOString().slice(0, 10);
}

function shiftDays(localDate, days) {
  return isoDate(dateValue(localDate) + days * DAY_MS);
}

function shiftMonths(localDate, months) {
  const date = new Date(`${localDate}T00:00:00Z`);
  const originalDay = date.getUTCDate();
  date.setUTCDate(1);
  date.setUTCMonth(date.getUTCMonth() + months);
  const lastDay = new Date(
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)
  ).getUTCDate();
  date.setUTCDate(Math.min(originalDay, lastDay));
  return date.toISOString().slice(0, 10);
}

export function daysInclusive(startDate, endDate) {
  return Math.floor((dateValue(endDate) - dateValue(startDate)) / DAY_MS) + 1;
}

export function analyticsRange(periodId, endDate, minimumDate) {
  const period = ANALYTICS_PERIODS.find((item) => item.id === periodId);
  if (!period || period.id === "all") {
    return {
      id: "all",
      startDate: minimumDate,
      endDate,
      previous: null
    };
  }

  const requestedStart = shiftDays(shiftMonths(endDate, -period.months), 1);
  const startDate = requestedStart < minimumDate ? minimumDate : requestedStart;
  const durationDays = daysInclusive(startDate, endDate);
  const previousEnd = shiftDays(startDate, -1);
  const previousStart = shiftDays(previousEnd, -(durationDays - 1));

  return {
    id: period.id,
    startDate,
    endDate,
    previous: {
      startDate: previousStart,
      endDate: previousEnd
    }
  };
}

export function periodAvailability(periodId, minimumDate, endDate) {
  const period = ANALYTICS_PERIODS.find((item) => item.id === periodId);
  if (!period || period.id === "all") return true;
  const availableDays = daysInclusive(minimumDate, endDate);
  const requestedDays = daysInclusive(
    shiftDays(shiftMonths(endDate, -period.months), 1),
    endDate
  );
  return availableDays / requestedDays >= 0.75;
}

export function inDateRange(localDate, range) {
  return localDate >= range.startDate && localDate <= range.endDate;
}

function weekKey(localDate) {
  const date = new Date(`${localDate}T00:00:00Z`);
  const weekday = (date.getUTCDay() + 6) % 7;
  date.setUTCDate(date.getUTCDate() - weekday);
  return date.toISOString().slice(0, 10);
}

function clockSeconds(localTime) {
  const match = String(localTime || "").match(/^(\d{2}):(\d{2})(?::(\d{2}))?$/);
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  const seconds = Number(match[3] || 0);
  if (hours > 23 || minutes > 59 || seconds > 59) return null;
  return hours * 3600 + minutes * 60 + seconds;
}

export function sessionDuration(session, sets) {
  const recordedSeconds = Number(session?.duration_seconds);
  if (
    session?.duration_seconds != null &&
    Number.isFinite(recordedSeconds) &&
    recordedSeconds >= 0
  ) {
    return {
      seconds: Math.round(recordedSeconds),
      estimated: false
    };
  }

  if (isLegacyFitnessPoint(session)) return { seconds: null, estimated: false };
  const startSeconds = clockSeconds(session?.local_start_time);
  const sessionSets = sets.filter((set) => set.session_id === session?.session_id);
  const timedSets = sessionSets
    .map((set) => ({
      seconds: clockSeconds(set.local_time),
      minutePrecision: /^\d{2}:\d{2}$/.test(String(set.local_time || ""))
    }))
    .filter((set) => Number.isFinite(set.seconds));
  if (!Number.isFinite(startSeconds) || !timedSets.length) {
    return { seconds: null, estimated: true };
  }

  const lastSet = timedSets.sort((left, right) => left.seconds - right.seconds).at(-1);
  let seconds = lastSet.seconds - startSeconds;
  if (seconds < 0) seconds += 24 * 60 * 60;
  if (lastSet.minutePrecision) seconds += 60;
  if (seconds < 0 || seconds > 12 * 60 * 60) {
    return { seconds: null, estimated: true };
  }

  return {
    seconds: Math.round(seconds),
    estimated: true
  };
}

export function groupSessionSets(sets) {
  const groups = new Map();
  for (const set of sets) {
    if (!groups.has(set.session_id)) groups.set(set.session_id, []);
    groups.get(set.session_id).push(set);
  }
  return groups;
}

function summarizeSessions(periodSessions, periodSets) {
  const bySession = groupSessionSets(periodSets);
  const durations = periodSessions
    .map(session => sessionDuration(session, bySession.get(session.session_id) || []))
    .filter((duration) => Number.isFinite(duration.seconds));

  return {
    workouts: periodSessions.length,
    sets: periodSets.length,
    volume: periodSets.reduce(
      (sum, set) => sum + (Number(set.volume_kg) || 0),
      0
    ),
    activeWeeks: new Set(periodSessions.map((session) => weekKey(session.local_date)))
      .size,
    durationSeconds: durations.reduce((sum, duration) => sum + duration.seconds, 0),
    durationWorkouts: durations.length,
    estimatedDurationWorkouts: durations.filter((duration) => duration.estimated).length
  };
}

export function summarizeRange(sessions, sets, range) {
  const periodSessions = sessions.filter((session) =>
    inDateRange(session.local_date, range)
  );
  const startDays = new Map(sessions.map(session=>[session.session_id,session.local_date]));
  const periodSets = sets.filter(set => inDateRange(startDays.get(set.session_id) ?? set.local_date,range));

  return summarizeSessions(periodSessions, periodSets);
}

function previousMonthKey(month) {
  const date = new Date(`${month}-01T00:00:00Z`);
  date.setUTCMonth(date.getUTCMonth() - 1);
  return date.toISOString().slice(0, 7);
}

export function monthlyHistory(sessions, sets) {
  const sessionsByMonth = new Map();
  for (const session of sessions) {
    const month = String(session.local_date || "").slice(0, 7);
    if (!/^\d{4}-\d{2}$/.test(month)) continue;
    if (!sessionsByMonth.has(month)) sessionsByMonth.set(month, []);
    sessionsByMonth.get(month).push(session);
  }

  const months = [...sessionsByMonth.keys()].sort();
  const oldestBySource = new Map();
  const monthBySession = new Map();
  const setsByMonth = new Map();
  for (const month of months) {
    const legacy = sessionsByMonth.get(month).every(isLegacyFitnessPoint);
    if (!oldestBySource.has(legacy)) oldestBySource.set(legacy, month);
    setsByMonth.set(month, []);
    for (const session of sessionsByMonth.get(month)) monthBySession.set(session.session_id, month);
  }
  for (const set of sets) setsByMonth.get(monthBySession.get(set.session_id))?.push(set);
  const summaries = new Map();

  for (const month of months) {
    const monthSessions = sessionsByMonth.get(month).sort((left, right) => compareSessions(right, left));
    const monthSets = setsByMonth.get(month);
    summaries.set(month, {
      month,
      sessions: monthSessions,
      ...summarizeSessions(monthSessions, monthSets)
    });
  }

  return [...summaries.values()]
    .sort((left, right) => right.month.localeCompare(left.month))
    .map((summary) => {
      const previousMonth = previousMonthKey(summary.month);
      const previous = summaries.get(previousMonth);
      const legacy = summary.sessions.every(isLegacyFitnessPoint);
      const earliestMonth = oldestBySource.get(legacy);
      const canCompare = earliestMonth && previousMonth >= earliestMonth &&
        (!previous || previous.sessions.every(isLegacyFitnessPoint) === legacy);
      return {
        ...summary,
        previous: canCompare
          ? previous || {
              month: previousMonth,
              workouts: 0,
              sets: 0,
              volume: 0,
              activeWeeks: 0,
              durationSeconds: 0,
              durationWorkouts: 0,
              estimatedDurationWorkouts: 0
            }
          : null
      };
    });
}

export function percentChange(currentValue, previousValue) {
  const current = Number(currentValue) || 0;
  const previous = Number(previousValue) || 0;
  if (!previous) return null;
  return ((current - previous) / previous) * 100;
}

function median(values) {
  const sorted = values
    .filter((value) => Number.isFinite(value))
    .sort((a, b) => a - b);
  if (!sorted.length) return null;
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2
    ? sorted[middle]
    : (sorted[middle - 1] + sorted[middle]) / 2;
}

function sessionIntervals(sets) {
  const series = sets.every(set=>Number.isFinite(Date.parse(set.recorded_at_utc)))
    ? [...sets].sort(compareRecordedSets) : orderExerciseSets(sets);
  const intervals = [];
  for (let index = 1; index < series.length; index++) {
    const seconds = setIntervalSeconds(series[index-1],series[index]);
    if (seconds > 0 && seconds <= 30 * 60) intervals.push(seconds);
  }
  return { medianSeconds:median(intervals), count:intervals.length };
}

// A historical reading never applies today's formula or rep limit to an old row.
export function setStrengthEstimate(set) {
  const value = set.estimated_1rm_kg;
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : null;
}

// Explicit, stable bases for legacy records. Blank means the original basis was not specified.
export function recordedStrengthBasis() { return ""; }

export function exerciseSessionCounts(sets, sessions, range, { exact = false } = {}) {
  const byId = exact ? null : new Map(sessions.map(session => [session.session_id, session]));
  const byExercise = new Map();
  for (const set of sets) {
    const session = byId?.get(set.session_id);
    const day = session?.local_date ?? set.local_date;
    if (isLegacyFitnessPoint(session) || !inDateRange(day, range)) continue;
    const exerciseId = exact ? set.exercise_id : statisticsExerciseId(set.exercise_id);
    if (!byExercise.has(exerciseId)) byExercise.set(exerciseId, new Set());
    byExercise.get(exerciseId).add(set.session_id);
  }
  return new Map([...byExercise].map(([exerciseId,ids]) => [exerciseId,ids.size]));
}

export function exerciseSeries(sets, exerciseId, range, sessions = []) {
  const grouped = new Map();
  const id = statisticsExerciseId(exerciseId);
  const byId = new Map(sessions.map(session => [session.session_id, session]));

  for (const set of sets) {
    const session = byId.get(set.session_id);
    const groupDay = session?.local_date ?? set.local_date;
    if (isLegacyFitnessPoint(session) || statisticsExerciseId(set.exercise_id) !== id || !inDateRange(groupDay, range)) {
      continue;
    }
    const key = set.session_id;
    if (!grouped.has(key)) {
      grouped.set(key, {
        sessionId: set.session_id,
        date: groupDay,
        time: normalizeTime(session?.local_start_time ?? set.local_time),
        sets: []
      });
    }
    grouped.get(key).sets.push(set);
  }

  return [...grouped.values()]
    .map((session) => {
      session.sets = orderExerciseSets(session.sets);
      const intervals = sessionIntervals(session.sets);
      const best = session.sets
        .map(set => ({ set, estimate: setStrengthEstimate(set) }))
        .sort((a, b) => (b.estimate || 0) - (a.estimate || 0) ||
          (Number(b.set.weight_effective_kg) || 0) - (Number(a.set.weight_effective_kg) || 0))[0];
      const bestSet = best?.set;

      return {
        sessionId: session.sessionId,
        date: session.date,
        time: session.time,
        e1rm: best?.estimate ?? null,
        e1rmBasis: best?.estimate == null ? "" : recordedStrengthBasis(best.set.exercise_id),
        bestWeight: Math.max(
          0,
          ...session.sets.map((set) => Number(set.weight_effective_kg) || 0)
        ),
        volume: session.sets.reduce(
          (sum, set) => sum + (Number(set.volume_kg) || 0),
          0
        ),
        setCount: session.sets.length,
        sets: session.sets,
        intervalSeconds: intervals.medianSeconds,
        intervalCount: intervals.count,
        bestSet: bestSet
          ? {
              weight: Number(bestSet.weight_effective_kg) || 0,
              reps: Number(bestSet.reps) || 0,
              comment: bestSet.comment || ""
            }
          : null
      };
    })
    .sort(
      (a, b) =>
        a.date.localeCompare(b.date) ||
        String(a.time || "").localeCompare(String(b.time || "")) ||
        String(a.sessionId).localeCompare(String(b.sessionId))
    );
}

export function movingAverage(values, windowSize = 3) {
  return values.map((_, index) => {
    const window = values
      .slice(Math.max(0, index - windowSize + 1), index + 1)
      .filter((value) => Number.isFinite(value));
    if (!window.length) return null;
    return window.reduce((sum, value) => sum + value, 0) / window.length;
  });
}

function edgeAverage(values, fromEnd = false) {
  const valid = values.filter((value) => Number.isFinite(value));
  const size = Math.min(3, Math.floor(valid.length / 2));
  if (!size) return null;
  const edge = fromEnd ? valid.slice(-size) : valid.slice(0, size);
  return edge.reduce((sum, value) => sum + value, 0) / edge.length;
}

export function exerciseProgressSummary(series, e1rmEnabled = true) {
  const strengthKey = e1rmEnabled ? "e1rm" : "bestWeight";
  const strengthValues = series
    .map((point) => Number(point[strengthKey]))
    .filter((value) => Number.isFinite(value) && value > 0);
  const intervalValues = series
    .map((point) => Number(point.intervalSeconds))
    .filter((value) => Number.isFinite(value) && value > 0);
  const volumeValues = series
    .map((point) => Number(point.volume))
    .filter((value) => Number.isFinite(value) && value >= 0);

  return {
    sessions: series.length,
    currentStrength: strengthValues.at(-1) ?? null,
    bestStrength: strengthValues.length ? Math.max(...strengthValues) : null,
    strengthChangePercent:
      strengthValues.length >= 4
        ? percentChange(
            edgeAverage(strengthValues, true),
            edgeAverage(strengthValues)
          )
        : null,
    bestWeight: Math.max(
      0,
      ...series.map((point) => Number(point.bestWeight) || 0)
    ),
    latestVolume: volumeValues.at(-1) ?? null,
    bestVolume: volumeValues.length ? Math.max(...volumeValues) : null,
    averageVolume: volumeValues.length
      ? volumeValues.reduce((sum, value) => sum + value, 0) / volumeValues.length
      : null,
    medianIntervalSeconds: median(intervalValues),
    intervalMeasurements: series.reduce(
      (sum, point) => sum + (Number(point.intervalCount) || 0),
      0
    ),
    intervalSessions: intervalValues.length
  };
}

export function topExerciseSessions(series, e1rmEnabled = true, limit = 3) {
  const strengthKey = e1rmEnabled ? "e1rm" : "bestWeight";
  return [...series]
    .filter((point) => Number(point[strengthKey]) > 0)
    .sort(
      (a, b) =>
        Number(b[strengthKey]) - Number(a[strengthKey]) ||
        Number(b.volume) - Number(a.volume) ||
        b.date.localeCompare(a.date)
    )
    .slice(0, limit);
}

export function rankExerciseProgress(sets, exercises, range) {
  const recorded = new Map();
  for (const set of sets) {
    const id = statisticsExerciseId(set.exercise_id);
    if (!recorded.has(id)) recorded.set(id, []);
    recorded.get(id).push(set);
  }
  return exercises
    .filter(exercise => recorded.has(exercise.exercise_id))
    .map((exercise) => {
      const series = exerciseSeries(recorded.get(exercise.exercise_id), exercise.exercise_id, range).filter(
        (point) => Number.isFinite(point.e1rm)
      );
      if (series.length < 4) return null;
      const start = edgeAverage(series.map((point) => point.e1rm));
      const latest = edgeAverage(
        series.map((point) => point.e1rm),
        true
      );
      return {
        exerciseId: exercise.exercise_id,
        name: uiExercise(exercise),
        sessions: series.length,
        start,
        latest,
        changePercent: percentChange(latest, start)
      };
    })
    .filter(Boolean)
    .sort(
      (a, b) =>
        (b.changePercent ?? Number.NEGATIVE_INFINITY) -
        (a.changePercent ?? Number.NEGATIVE_INFINITY)
    );
}

export function muscleGroupDistribution(sets, exercises, range) {
  const exerciseGroups = new Map(
    exercises.map((exercise) => [
      exercise.exercise_id,
      exerciseCatalogGroup(exercise.exercise_id)
    ])
  );
  const counts = new Map();

  for (const set of sets) {
    if (!inDateRange(set.local_date, range)) continue;
    const group = exerciseGroups.get(statisticsExerciseId(set.exercise_id)) || exerciseCatalogGroup(set.exercise_id);
    counts.set(group, (counts.get(group) || 0) + 1);
  }

  const total = [...counts.values()].reduce((sum, value) => sum + value, 0);
  return [...counts.entries()]
    .map(([group, setCount]) => ({
      group,
      setCount,
      share: total ? (setCount / total) * 100 : 0
    }))
    .sort((a, b) => b.setCount - a.setCount);
}

export function activityCalendar(sets, range) {
  const counts = new Map();
  for (const set of sets) {
    if (!inDateRange(set.local_date, range)) continue;
    counts.set(set.local_date, (counts.get(set.local_date) || 0) + 1);
  }

  const days = [];
  for (
    let value = dateValue(range.startDate);
    value <= dateValue(range.endDate);
    value += DAY_MS
  ) {
    const date = isoDate(value);
    days.push({ date, setCount: counts.get(date) || 0 });
  }
  return days;
}

export function activityLevel(setCount, maximumSetCount) {
  if (!setCount || !maximumSetCount) return 0;
  const ratio = setCount / maximumSetCount;
  if (ratio <= 0.25) return 1;
  if (ratio <= 0.5) return 2;
  if (ratio <= 0.75) return 3;
  return 4;
}
