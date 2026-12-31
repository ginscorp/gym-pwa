import { uiText, uiExercise, uiLabel, uiTitle, uiLocale, uiFormat, inEnglish, chartColor, uiTheme } from "./lib/ui-language.js";
import { reportForDisplay } from "./lib/local-report.js";
import { appearanceMarkup, wireAppearance, weekDial } from "./lib/appearance.js";
import { archiveView, createFitnessArchive, wireArchiveView } from "./lib/fitness-archive.js";
import { createFitnessJournal, coverageForDisplay, dayOnlyGroups, fitnessJournalCounts, fitnessRowsMarkup, historicalTimingText, monthsWithJournal, rowsForPeriod } from "./lib/fitness-journal.js";
import { CALCULATED_E1RM_FORMULA, calculatedE1rmSeries, validCalculatedRows } from "./lib/calculated-e1rm.js";
import { samePullVersion, validPullVersion } from "./lib/pull-version.js";
import { compareRecordedSets, numberedExerciseSets, orderExerciseSets } from "./lib/set-order.js";
import { COMPATIBILITY_SHELL } from "./config/release-mode.js";
import { exerciseImageCredit, exerciseImageUrl } from "./config/exercise-media.js";
import { buildExerciseIndex } from "./lib/exercise-search.js";
import { chartInk, chartAxisDates, chartDateRange, chartSelectionRange, chartSessionLabels, chartTimestamp } from "./lib/chart-dates.js";
import { openExpandedChart } from "./lib/expanded-chart.js";
import { CATALOG_PROTOCOL, EXERCISE_LIBRARY, EXERCISES_WITH_LOAD_MODES, exerciseDirectoryId } from "./config/exercise-library.js";
import { catalogExerciseDisplay, withExerciseNames } from "./config/exercise-names.js";
import { personalPlanId, personalTrainingPlans, trainingPlanValue } from "./lib/training-plans.js";
import { setupPwa } from "./lib/pwa-update.js";
import { canonicalJson, moscowEvent, uuid, compareSessions, timeKey, compareTime, encodeHistoryKey, decodeHistoryKey } from "./lib/entity-contract.js";
import { beginHistoryRestore, mergeBootstrap, mergePull, readPullVersion, removePrepared, repairMissingWorkout, resolveConflict, restoreHistory, setMeta, validRestoreSnapshot } from "./lib/local-sync-store.js";
import { createSyncCoordinator } from "./lib/sync.js";
import {
  cacheExerciseHistory,
  completeWorkoutAndQueue,
  deleteOne,
  ensureDefaultSettings,
  getCachedExerciseHistory,
  getAll,
  getOne,
  getSnapshot,
  getWorkoutSnapshot,
  putOne,
  replaceWorkoutExercise,
  resetLocalDatabase,
  restoreCompletedWorkout,
  saveEntityAndQueue,
  saveSettingAndQueue,
  updateExistingWorkout
} from "./db.js?v=26";
import {
  CLEAN_BASELINE,
  TRAINING_TEMPLATES,
  canonicalExerciseId,
  catalogExerciseId,
  catalogExerciseIds,
  statisticsExerciseId,
  statisticsExerciseIds,
  exerciseInputWeightFor,
  compareExercises,
  exerciseCatalogGroup,
  exerciseConfig,
  exerciseMetricProfile
} from "./config/training-config.js?v=32";
import {
  calculateSetMetrics,
  effectiveWeight,
  sumVolume
} from "./lib/calculations.js?v=25";
import {
  combineSetComment,
  displayDecimalInput,
  displaySetComment,
  exerciseNoteFromComment,
  suggestedExerciseNote,
  parseDecimalInput,
  rpeFromComment,
  formatTimeSpent,
} from "./lib/workout-data.js?v=27";
import {
  completedTimerState,
  canResumeWorkout,
  recentWorkoutToResume,
  resumedWorkoutState,
  timerStateAfterSignal,
  staleWorkoutResolution,
  workoutCompletionDuration
} from "./lib/workout-lifecycle.js?v=4";
import {
  ANALYTICS_PERIODS,
  activityLevel,
  analyticsRange,
  exerciseProgressSummary,
  exerciseSeries,
  exerciseSessionCounts,
  inDateRange,
  monthlyHistory,
  movingAverage,
  muscleGroupDistribution,
  percentChange,
  periodAvailability,
  rankExerciseProgress,
  recordedStrengthBasis,
  setStrengthEstimate,
  sessionDuration,
  summarizeRange,
  topExerciseSessions
} from "./lib/analytics.js?v=28";

import { classifyWarmups, fitnessPointCoverage, fitnessPointCoverageLabel, isLegacyFitnessPoint, workingSets } from "./lib/working-sets.js";
import { activityMonth, rhythmCalendar, rhythmMarkup, rhythmRecords } from "./lib/activity-rhythm.js";
import { compareExerciseSessions } from "./lib/session-comparison.js";
import { calendarHref, weekActivity, weekDayHref, journalSessions, equipmentLabel } from "./lib/presentation.js?v=2";
import { buildReport, completedData, equalPreviousRange, monthComparisonRanges, repeatPlan, validateRange } from "./lib/reports.js?v=1";
import { captureReportDraft, hasUnsavedReportComment, setReportRange, recordsMarkup, reportsView, wireReports } from "./lib/report-ui.js?v=4";
import { acquireSignalSession, signalAudioMode, playTwoToneSignal } from "./lib/audio-playback.js?v=2";

import { volumeScale } from "./lib/volume-scale.js";
import { VERSION } from "./config/version.js";
const TIMEZONE = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
const COUNTRY = "Local";
const app = document.querySelector("#app");
app.addEventListener("error", event => {
  if (event.target.matches?.("[data-exercise-image]")) event.target.remove();
}, true);
const toastRegion = document.querySelector("#toast-region");

let state = {
  exercises: [],
  sessions: [],
  sets: [],
  currentWorkout: null,
  syncQueue: [],
  settings: {}
};
let deferredInstallPrompt = null;
let audioContext = null;
let audioStatus = "needs_interaction";
let audioGestureArmed = false;
let timerSignalInFlight = null;
let wakeLockSentinel = null;
let wakeLockStatus = "idle";
let wakeLockErrorName = "";
let apiStatus = "unknown";
let csrfToken = null;
let authMode = null;
let historyRestorePending = null;
let historyRestoreBusy = false;
let analyticsChart = null;
let progressChart = null;
let exerciseAnalyticsChart = null;
let staleWorkoutCheckRunning = false;
const openTrainingPlans = new Set();
let journalUi = { period: "all", day: "", monthsVisible: 3, openMonths: new Set(), openSummaries: new Set() };
let dashboardTemplateId = null;
let comparisonMode = "elapsed";
let repeatSourceId = null;
let chartSelecting = false;
let isSavingSet = false;
let isStartingWorkout = false;
let isFinishingWorkout = false;
let isResumingWorkout = false;
let workoutDecisionDialog = null;
let lastSavedSet = null;
const workoutDrafts = new Map();
let exerciseIndex;
let personalDirectory;
function directoryIndex() {
  if (!exerciseIndex) refreshExerciseIndex();
  return exerciseIndex;
}
const exerciseDirectory = { all: true, search: "", group: "", equipment: "", limit: 36 };
let analyticsUi = {
  period: "6m",
  exerciseId: null,
  metric: "e1rm",
  customRange: null,
  chartRange: null,
  rangeDraft: null,
  rangeOpen: false,
  workingOnly: true,
  compare: {},
  comparisonSetsOpen: false,
  fitChart: false
};
let activityUi = { rangeKey: "", year: null, month: null, day: null };
let expandedNavigation = null;
const expandedChartRoute = "#/progress/chart";
let exerciseAnalyticsUi = {
  exerciseId: null,
  period: "6m",
  mode: "strength"
};

const ANALYTICS_METRICS = {
  e1rm: { get label() { return uiText("Сохранённый e1RM", "Saved e1RM"); }, get unit() { return uiText("кг", "kg"); }, chartType: "line" },
  calculatedE1rm: { get label() { return uiText("Расчётный e1RM", "Estimated e1RM"); }, get unit() { return uiText("кг", "kg"); }, chartType: "scatter" },
  bestWeight: { get label() { return uiText("Лучший вес", "Best weight"); }, get unit() { return uiText("кг", "kg"); }, chartType: "line" },
  volume: { get label() { return uiText("Объём", "Volume"); }, get unit() { return uiText("кг", "kg"); }, chartType: "bar" },
  setCount: { get label() { return uiText("Подходы", "Sets"); }, unit: "", chartType: "bar" }
};

const EXERCISE_ANALYTICS_MODES = {
  strength: { get label() { return uiText("Сила", "Strength"); } },
  volume: { get label() { return uiText("Объём", "Volume"); } },
  intervals: { get label() { return uiText("Интервалы", "Rest intervals"); } }
};

const numberFormatter = uiFormat(Intl.NumberFormat, {
  maximumFractionDigits: 1
});
const dateFormatter = uiFormat(Intl.DateTimeFormat, {
  day: "numeric",
  month: "long",
  year: "numeric",
  timeZone: TIMEZONE
});
const shortDateFormatter = uiFormat(Intl.DateTimeFormat, {
  day: "2-digit",
  month: "short",
  timeZone: TIMEZONE
});
const monthFormatter = uiFormat(Intl.DateTimeFormat, {
  month: "long",
  year: "numeric",
  timeZone: TIMEZONE
});

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function redirectToLogin() {
  const next = `${location.pathname}${location.search}${location.hash}`;
  location.replace(`/login?next=${encodeURIComponent(next)}`);
}

async function apiFetch(input, init = {}) {
  const headers = new Headers(init.headers);
  headers.set("X-Gym-Catalog-Protocol", CATALOG_PROTOCOL);
  const response = await fetch(input, {
    credentials: "same-origin",
    signal:AbortSignal.timeout?.(15000),
    ...init,
    headers
  });
  if (response.status === 401) {
    await Promise.allSettled([fitnessArchive.forget(),fitnessJournal.forget(),calculatedE1rm.forget()]);
    await flushDraft().catch(()=>{});
    const error = new Error(uiText("Записи на устройстве. Нужно снова войти.", "Your data is on this device. Sign in again."));
    error.status=401;
    apiStatus="needs_auth";
    refreshConnection();
    throw error;
  }
  return response;
}

async function refreshAuthSession() {
  const response = await apiFetch("/auth/status", { cache: "no-store" });
  if (!response.ok) throw new Error(uiText("Не удалось проверить сессию", "Could not verify the session"));
  const payload = await response.json();
  csrfToken = payload.csrf_token;
  authMode = payload.mode;
  if (typeof payload.username === "string" && payload.username) await setMeta("history_restore_owner",payload.username);
  return payload;
}

async function responseIsInvalidCsrf(response) {
  if (response.status !== 403) return false;
  const result = await response.clone().json().catch(() => ({}));
  return result.error === "Invalid CSRF token";
}

async function csrfApiFetch(input, init = {}) {
  async function sendWithCurrentToken() {
    if (!csrfToken) await refreshAuthSession();
    const headers = new Headers(init.headers || {});
    headers.set("X-CSRF-Token", csrfToken);
    return apiFetch(input, {
      ...init,
      headers
    });
  }

  let response = await sendWithCurrentToken();
  if (await responseIsInvalidCsrf(response)) {
    csrfToken = null;
    await refreshAuthSession();
    response = await sendWithCurrentToken();
  }
  return response;
}

function formatNumber(value) {
  return numberFormatter.format(Number(value) || 0);
}

function formatDate(localDate, short = false) {
  if (!localDate) return uiText("Нет данных", "No data");
  const date = new Date(`${localDate}T12:00:00`);
  return (short ? shortDateFormatter : dateFormatter).format(date);
}

function formatMonth(month) {
  if (!/^\d{4}-\d{2}$/.test(String(month || ""))) return uiText("Нет данных", "No data");
  return monthFormatter.format(new Date(`${month}-01T12:00:00`));
}

function nowInMoscow() { return moscowEvent(); }

function routeParts() {
  const hash = location.hash.replace(/^#\/?/, "") || "dashboard";
  return hash.split("/").map(decodeURIComponent);
}

function workoutTitle(workout) {
  if(!workout) return "";
  return workout.template_id?.startsWith("training_plan_v1_") ? workout.template_name : uiLabel(workout.template_name);
}
function trainingPlans() {
  return [...TRAINING_TEMPLATES, ...personalTrainingPlans(state.settings)];
}

// Arrays are replaced on a new snapshot or workout edit. Never retain an old history.
const lookupCaches = new WeakMap();
function lookup(rows, key, value) {
  let index = lookupCaches.get(rows);
  if (!index) {
    index = new Map(rows.map(row => [row[key], row]));
    lookupCaches.set(rows, index);
  }
  return index.get(value);
}
const exerciseGroups = new WeakMap();
function recordedGroups() {
  let groups = exerciseGroups.get(state.sets);
  if (!groups) {
    groups = groupBy(state.sets, row => statisticsExerciseId(row.exercise_id));
    exerciseGroups.set(state.sets, groups);
  }
  return groups;
}

function exerciseById(exerciseId) {
  const canonicalId = canonicalExerciseId(exerciseId);
  const exercise = lookup(state.exercises, "exercise_id", canonicalId);
  if (!exercise) return null;
  if (statisticsExerciseId(exerciseId) !== catalogExerciseId(exerciseId)) return exercise;
  // Keep the source ID for edits and weights in an existing workout.
  return catalogExerciseDisplay({ ...exercise, exercise_id: exerciseId });
}

function exerciseHistoryId(requested) {
  const id = statisticsExerciseId(requested);
  if (recordedGroups().has(id)) return id;
  return catalogExerciseId(requested);
}

function sessionById(sessionId) {
  return lookup(state.sessions, "session_id", sessionId);
}

const sessionSetIndexes = new WeakMap();
function setsForSession(sessionId) {
  let index = sessionSetIndexes.get(state.sets);
  if (!index) {
    index = groupBy(state.sets, set => set.session_id);
    sessionSetIndexes.set(state.sets, index);
  }
  return [...(index.get(sessionId) || [])].sort(compareRecordedSets);
}

function setsForExercise(exerciseId) {
  return [...(recordedGroups().get(statisticsExerciseId(exerciseId)) || [])]
    .sort((a, b) => compareRecordedSets(b, a));
}

function compareSetsByExerciseOrder(left, right) {
  return (
    (Number(left.set_number) || 0) - (Number(right.set_number) || 0) ||
    String(left.local_datetime || "").localeCompare(String(right.local_datetime || "")) ||
    String(left.set_id || "").localeCompare(String(right.set_id || ""))
  );
}

function latestPreviousExerciseSets(exerciseSets, currentSessionId) {
  const previousSets = exerciseSets.filter(set => !set.pending_delete && set.session_id !== currentSessionId);
  if (!previousSets.length) return [];
  const previousIds = new Set(previousSets.map(set=>set.session_id));
  const current = sessionById(currentSessionId);
  const latestSessionId = state.sessions.find(s=>previousIds.has(s.session_id) &&
    (!current || compareSessions(s,current)<0))?.session_id;
  return orderExerciseSets(previousSets.filter(set => set.session_id === latestSessionId));
}

function sessionSummary(sessionId) {
  const sets = setsForSession(sessionId);
  const duration = sessionDuration(sessionById(sessionId), sets);
  return {
    sets,
    exerciseCount: statisticsExerciseIds(sets.map(set => set.exercise_id)).length,
    setCount: sets.length,
    volume: sumVolume(sets),
    duration
  };
}

function analyticsContext(data = completedData(state)) {
  const today = nowInMoscow().date;
  const dates = [
    ...state.sessions.map((session) => session.local_date),
    ...state.sets.map((set) => set.local_date)
  ].filter(Boolean);
  const minimumDate = dates.length ? dates.sort()[0] : today;

  if (!periodAvailability(analyticsUi.period, minimumDate, today)) {
    analyticsUi.period = periodAvailability("6m", minimumDate, today) ? "6m" : "all";
  }

  const filteredRange = analyticsUi.chartRange || analyticsUi.customRange;
  const range = filteredRange ? { ...filteredRange, previous: equalPreviousRange(filteredRange) } : analyticsRange(analyticsUi.period, today, minimumDate);
  const exact = analyticsUi.metric === "calculatedE1rm";
  if (!exact && analyticsUi.exerciseId) {
    analyticsUi.exerciseId = exerciseHistoryId(analyticsUi.exerciseId);
  }
  const sessionCounts = exerciseSessionCounts(data.sets,data.sessions,range,{exact});
  const exerciseOptions = state.exercises
    .filter(exercise => sessionCounts.has(exercise.exercise_id) || exercise.exercise_id === analyticsUi.exerciseId)
    .map(exercise => ({exercise, sessions:sessionCounts.get(exercise.exercise_id) ?? 0}))
    .sort((a,b)=>b.sessions-a.sessions || uiExercise(a.exercise).localeCompare(uiExercise(b.exercise),uiLocale()));

  if (!exerciseOptions.some(item=>item.exercise.exercise_id===analyticsUi.exerciseId)) {
    analyticsUi.exerciseId=exerciseOptions[0]?.exercise.exercise_id || null;
  }

  return {
    today,
    minimumDate,
    range,
    exerciseOptions
  };
}

function analyticsSets(sets) {
  const recorded = sets.filter(set => !set.pending_delete);
  return analyticsUi.workingOnly ? workingSets(recorded, classifyWarmups(state.sets, state.sessions)) : recorded;
}

function exerciseAnalyticsContext(exerciseId) {
  const today = nowInMoscow().date;
  const exerciseDates = setsForExercise(exerciseId)
    .map((set) => set.local_date)
    .filter(Boolean)
    .sort();
  const minimumDate = exerciseDates[0] || today;

  if (exerciseAnalyticsUi.exerciseId !== exerciseId) {
    exerciseAnalyticsUi = {
      exerciseId,
      period: periodAvailability("6m", minimumDate, today) ? "6m" : "all",
      mode: "strength"
    };
  }

  if (!periodAvailability(exerciseAnalyticsUi.period, minimumDate, today)) {
    exerciseAnalyticsUi.period = periodAvailability("6m", minimumDate, today)
      ? "6m"
      : "all";
  }

  const range = analyticsRange(exerciseAnalyticsUi.period, today, minimumDate);
  const sets = exerciseAnalyticsUi.mode === "intervals" ? state.sets : workingSets(state.sets, classifyWarmups(state.sets, state.sessions));
  const series = exerciseSeries(sets, exerciseId, range, state.sessions);

  return {
    today,
    minimumDate,
    range,
    series
  };
}

function analyticsDeltaMarkup(currentValue, previousValue) {
  const change = percentChange(currentValue, previousValue);
  if (change === null) return uiText("<span class=\"analytics-delta neutral\">нет сравнения</span>", "<span class=\"analytics-delta neutral\">no comparison</span>");
  const rounded = Math.round(change);
  const sign = rounded > 0 ? "+" : "";
  const className = rounded > 0 ? "positive" : rounded < 0 ? "negative" : "neutral";
  return `<span class="analytics-delta ${className}">${sign}${rounded}%</span>`;
}

function analyticsMetricValue(value, unit = "") {
  if (value == null || !Number.isFinite(Number(value))) return "—";
  return `${formatNumber(value)}${unit ? ` ${unit}` : ""}`;
}

function formatDuration(seconds) {
  if (!Number.isFinite(Number(seconds))) return "—";
  const rounded = Math.round(Number(seconds));
  const minutes = Math.floor(rounded / 60);
  const remainingSeconds = rounded % 60;
  if (!minutes) return `${remainingSeconds} ${uiText("сек", "sec")}`;
  return remainingSeconds
    ? `${minutes} ${uiText("мин", "min")} ${String(remainingSeconds).padStart(2, "0")} ${uiText("сек", "sec")}`
    : `${minutes} ${uiText("мин", "min")}`;
}

function formatSignedNumber(value, suffix = "") {
  const number = Number(value) || 0;
  const sign = number > 0 ? "+" : number < 0 ? "−" : "";
  return `${sign}${formatNumber(Math.abs(number))}${suffix}`;
}

function formatSignedTime(seconds) {
  const value = Number(seconds) || 0;
  const sign = value > 0 ? "+" : value < 0 ? "−" : "";
  return `${sign}${formatTimeSpent(Math.abs(value))}`;
}

function russianPlural(value, one, few, many) {
  if(inEnglish()) return Math.abs(Number(value)) === 1 ? one : many;
  const number = Math.abs(Number(value) || 0);
  const lastTwo = number % 100;
  const last = number % 10;
  if (lastTwo >= 11 && lastTwo <= 14) return many;
  if (last === 1) return one;
  if (last >= 2 && last <= 4) return few;
  return many;
}

function workoutNoun(value) {
  return russianPlural(value, uiText("тренировка", "workout"), uiText("тренировки", "workouts"), uiText("тренировок", "workouts"));
}

function comparisonClass(value) {
  return value > 0 ? "positive" : value < 0 ? "negative" : "neutral";
}

function monthlyComparisonMarkup(summary) {
  if (!summary.previous) {
    return uiText("<p class=\"month-comparison neutral\">Первый месяц в истории — сравнивать пока не с чем.</p>", "<p class=\"month-comparison neutral\">This is your first month. There is no previous month to compare.</p>");
  }

  const volumeDelta = summary.volume - summary.previous.volume;
  const workoutDelta = summary.workouts - summary.previous.workouts;
  const durationDelta = summary.durationSeconds - summary.previous.durationSeconds;
  const durationComparable =
    summary.durationWorkouts === summary.workouts &&
    summary.previous.durationWorkouts === summary.previous.workouts;
  return `
    <p class="month-comparison ${comparisonClass(volumeDelta)}">
      ${uiText("К предыдущему месяцу: объём", "Compared with last month, volume")} <strong>${formatSignedNumber(volumeDelta, uiText(" кг", " kg"))}</strong>,
      ${uiText("тренировок", "workouts")} <strong>${formatSignedNumber(workoutDelta)}</strong>,
      ${uiText("времени в зале", "time in the gym")} <strong>${durationComparable ? formatSignedTime(durationDelta) : uiText("неполные данные", "partial data")}</strong>.
    </p>
  `;
}

function timeSpentLabel(duration, estimated = false) {
  if (duration == null || !Number.isFinite(Number(duration))) return "—";
  return `${estimated ? "≈ " : ""}${formatTimeSpent(duration)}`;
}

function analyticsTimeDeltaMarkup(current, previous) {
  const comparable =
    current.durationWorkouts > 0 &&
    (previous.durationWorkouts > 0 || previous.workouts === 0);
  if (!comparable) {
    return uiText("<span class=\"analytics-delta neutral\">нет сравнения</span>", "<span class=\"analytics-delta neutral\">no comparison</span>");
  }
  const delta = current.durationSeconds - previous.durationSeconds;
  return `<span class="analytics-delta ${comparisonClass(delta)}">${formatSignedTime(delta)}</span>`;
}

function muscleGroupLabel(group) {
  const labels = {
    Chest: uiText("Грудь", "Chest"),
    Back: uiText("Спина", "Back"),
    Shoulders: uiText("Плечи", "Shoulders"),
    Arms: uiText("Руки", "Arms"),
    Biceps: uiText("Бицепс", "Biceps"),
    Triceps: uiText("Трицепс", "Triceps"),
    Legs: uiText("Ноги", "Legs"),
    Calves: uiText("Икры", "Calves"),
    Glutes: uiText("Ягодицы", "Glutes"),
    Forearms: uiText("Предплечья", "Forearms"),
    Traps: uiText("Трапеции", "Traps"),
    Quads: uiText("Квадрицепсы", "Quads"),
    Hamstrings: uiText("Задняя поверхность бедра", "Hamstrings"),
    Adductors: uiText("Приводящие мышцы бедра", "Hip adductors"),
    Abductors: uiText("Отводящие мышцы бедра", "Hip abductors"),
    Tibialis: uiText("Передняя поверхность голени", "Shins"),
    "Full Body": uiText("Всё тело", "Full body"),
    Neck: uiText("Шея", "Neck"),
    Core: uiText("Кор", "Core"),
    "Posterior Chain": uiText("Задняя цепь", "Posterior chain")
  };
  return labels[group] || uiLabel(group);
}

const exerciseSummaries = new WeakMap();
function exerciseSummary(exerciseId) {
  let summaries = exerciseSummaries.get(state.sets);
  if (summaries?.sessions !== state.sessions) {
    summaries = { sessions:state.sessions, entries:new Map() };
    exerciseSummaries.set(state.sets, summaries);
  }
  if (summaries.entries.has(exerciseId)) return summaries.entries.get(exerciseId);
  const sets = setsForExercise(exerciseId);
  const bestWeight = Math.max(0, ...sets.map((set) => Number(set.weight_effective_kg) || 0));
  const bestOneRepMax = bestEstimatedOneRepMax(workingSets(sets, classifyWarmups(state.sets, state.sessions)));
  const result = {
    sets,
    bestWeight,
    bestOneRepMax,
    totalVolume: sumVolume(sets),
    lastDate: sets[0]?.local_date || null
  };
  summaries.entries.set(exerciseId, result);
  return result;
}

function bestEstimatedOneRepMax(sets) {
  const values = sets
    .map(set => setStrengthEstimate(set))
    .filter(Number.isFinite);
  return values.length ? Math.max(...values) : null;
}

function e1rmBadgeMarkup(exerciseId, sets) {
  const metricProfile = exerciseMetricProfile(exerciseId);
  const working = workingSets(sets, classifyWarmups(state.sets, state.sessions));
  const value = bestEstimatedOneRepMax(working);
  if (value === null && !metricProfile.e1rmEnabled) return "";
  const bestSet = value === null ? null : working.find(set => setStrengthEstimate(set) === value);
  const label = bestSet ? recordedStrengthBasis(bestSet.exercise_id) : "";
  const basis = label ? ` · ${escapeHtml(uiLabel(label))}` : "";
  return `<span class="status-badge">e1RM ${
    value == null ? "—" : `${formatNumber(value)} ${uiText("кг", "kg")}`
  }${basis}</span>`;
}

function catalogOptions(values) {
  return values.map(value => `<option value="${escapeHtml(value)}">${escapeHtml(uiLabel(value))}</option>`).join("");
}

function personalExerciseIds() {
  return new Set([
    ...state.exercises.filter(exercise => !EXERCISE_LIBRARY.has(exercise.exercise_id)).map(exercise => exercise.exercise_id),
    ...state.sets.map(set => canonicalExerciseId(set.exercise_id)),
    ...(state.currentWorkout?.selected_exercise_ids || [])
  ].map(exerciseDirectoryId));
}

function groupBy(items, keySelector) {
  const groups = new Map();
  for (const item of items) {
    const key = keySelector(item);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(item);
  }
  return groups;
}

function showToast(message) {
  toastRegion.innerHTML = `<div class="toast">${escapeHtml(uiLabel(message))}</div>`;
  window.setTimeout(() => {
    toastRegion.innerHTML = "";
  }, 2600);
}

// A sync read can start before the picker commits and finish after it.
// Carry forward only our newer, valid local selection, never an old plan or timer.
let choiceRequest = 0;
let choiceCommit = 0;
function withCurrentChoice(incoming, readAt) {
  const local = state.currentWorkout;
  if (readAt === choiceCommit || !incoming || !local || local.session_id !== incoming.session_id ||
      !incoming.selected_exercise_ids?.includes(local.active_exercise_id)) return incoming;
  return { ...incoming, active_exercise_id:local.active_exercise_id };
}

async function chooseWorkoutExercise(exerciseId) {
  const id = state.currentWorkout?.session_id;
  const eligible = () => id && state.currentWorkout?.session_id===id &&
      state.currentWorkout.selected_exercise_ids?.includes(exerciseId);
  if (!eligible()) return false;
  const request = ++choiceRequest;
  await flushDraft();
  if (request!==choiceRequest || !eligible()) return false;
  const saved = await updateExistingWorkout({session_id:id, active_exercise_id:exerciseId}, ["active_exercise_id"]);
  if (!saved || request!==choiceRequest || !eligible()) return false;
  // Do not change the in-memory pointer until the IndexedDB transaction succeeded.
  choiceCommit++;
  state.currentWorkout.active_exercise_id=exerciseId;
  if (routeParts()[0]!=="workout") return false;
  render();
  return true;
}

async function reloadState() {
  const readAt = choiceCommit;
  const cachedExercises=state.exercises;
  const [snapshot,pending,receipts] = await Promise.all([
    getSnapshot({knownCatalog:state.pullVersion}),getOne("sync_meta","pending_history_restore"),getOne("sync_meta","history_restore_receipts")
  ]);
  historyRestorePending = pending?.value || null;
  state = {...snapshot,currentWorkout:withCurrentChoice(snapshot.currentWorkout,readAt),exercises:snapshot.exercises ?? cachedExercises,historyRestoreReceipts:receipts?.value || []};
  state.sessions.sort((a,b)=>compareSessions(b,a));
  for (const key of workoutDrafts.keys()) {
    if (!state.sessions.some(session=>key.startsWith(session.session_id + "/"))) workoutDrafts.delete(key);
  }
  if (snapshot.exercises) {
    state.exercises = snapshot.exercises
      .filter(({ exercise_id }) => canonicalExerciseId(exercise_id) === exercise_id)
      .map(withExerciseNames)
      .sort(compareExercises);
  }
  if (snapshot.exercises || COMPATIBILITY_SHELL) {
    exerciseIndex = null;
    // Keep search off the launch path but ready before the first visit to the directory.
    const catalog = state.exercises;
    if (window.requestIdleCallback) window.requestIdleCallback(() => {
      if (state.exercises === catalog && !exerciseIndex) directoryIndex();
    });
  }
}

function refreshExerciseIndex() {
  if (COMPATIBILITY_SHELL) {
    const retained = new Set(statisticsExerciseIds([
      ...state.sets.map(set => set.exercise_id),
      ...trainingPlans().flatMap(plan => plan.exercise_ids),
      ...(state.currentWorkout?.selected_exercise_ids || [])
    ]));
    exerciseIndex = buildExerciseIndex(state.exercises.filter(exercise =>
      !EXERCISE_LIBRARY.has(exercise.exercise_id) || retained.has(exercise.exercise_id)));
  } else {
    exerciseIndex = buildExerciseIndex(state.exercises);
  }
}

function applyWorkoutSnapshot({session,sets,workout,syncQueue}) {
  const id=session.session_id;
  const previousSets=state.sets.filter(row=>row.session_id===id);
  const previousRows=new Map(previousSets.map(row=>[row.set_id,row]));
  const nextSets=sets.map(row=>{
    const previous=previousRows.get(row.set_id);
    return previous && canonicalJson(previous)===canonicalJson(row) ? previous : row;
  });
  const setsChanged=previousSets.length!==nextSets.length || nextSets.some(row=>previousRows.get(row.set_id)!==row);
  if (setsChanged) {
    state.sets=[...state.sets.filter(row=>row.session_id!==id),...nextSets].sort((left,right)=>{
      if (left.set_id===right.set_id) return 0;
      return left.set_id<right.set_id ? -1 : 1;
    });
  }
  const sessionChanged=canonicalJson(sessionById(id) ?? null)!==canonicalJson(session);
  if (sessionChanged) state.sessions=[...state.sessions.filter(row=>row.session_id!==id),session].sort((a,b)=>compareSessions(b,a));
  const workoutChanged=canonicalJson(state.currentWorkout)!==canonicalJson(workout);
  const oldExerciseIds=[...previousSets.map(row=>row.exercise_id),...(state.currentWorkout?.selected_exercise_ids || [])];
  state.currentWorkout=workout;
  state.syncQueue=syncQueue;
  if (COMPATIBILITY_SHELL) {
    const currentIds=new Set([...sets.map(row=>row.exercise_id),...(workout.selected_exercise_ids || [])]);
    const oldIds=new Set(oldExerciseIds);
    if (oldIds.size!==currentIds.size || [...currentIds].some(exerciseId=>!oldIds.has(exerciseId))) refreshExerciseIndex();
  }
  if (lastSavedSet?.sessionId===id) {
    const saved=sets.find(row=>row.set_id===lastSavedSet.setId);
    if (saved) lastSavedSet.number=saved.set_number;
  }
  return setsChanged || sessionChanged || workoutChanged;
}

function connectionMarkup() {
  const pending=state.syncQueue || [];
  const blocked=pending.some(row=>row.phase==="blocked") || apiStatus==="blocked";
  const saved=navigator.onLine && apiStatus==="ok" && !pending.length;
  const label=blocked ? uiText("Нужно решить конфликт", "Resolve a conflict") : apiStatus==="needs_auth" ? uiText("Нужен вход", "Sign in required")
    : apiStatus==="upgrade" ? uiText("Нужно обновление", "Update required") : apiStatus==="syncing" ? uiText("Синхронизируем…", "Syncing…")
    : saved ? uiText("Всё сохранено", "All saved") : uiText("На устройстве", "On this device");
  const detail=pending.length ? `${pending.length} ${uiText("в очереди синхронизации", "pending sync")}` : label;
  return `<a class="connection ${saved?"online":""}" href="#/settings" title="${escapeHtml(detail)}" role="status"><span class="connection-dot" aria-hidden="true"></span><span>${label}</span></a>`;
}
function trainingSyncLabel() {
  if (state.syncQueue.some(op=>op.phase==="blocked") || apiStatus==="blocked") return uiText("Конфликт · проверь настройки", "Conflict · check settings");
  if (apiStatus==="needs_auth") return uiText("Для отправки нужен вход", "Sign in to sync");
  if (apiStatus==="upgrade") return uiText("Для отправки нужно обновление", "Update to sync");
  if (state.syncQueue.length) return navigator.onLine && apiStatus==="syncing" ? uiText("Отправляем…", "Sending…") : uiText("На устройстве · ждет отправки", "On this device · pending");
  return navigator.onLine && apiStatus==="ok" ? uiText("Синхронизировано", "Synced") : uiText("На устройстве", "On this device");
}
function recentSetMarkup(sets) {
  const set=sets.find(row=>row.set_id===lastSavedSet?.setId);
  const recent=set && Date.now()-lastSavedSet.at<12000 && canCorrect(set);
  return `<div class="recent-set" ${recent || state.syncQueue.length?"":"hidden"}>
    ${recent?`<div><strong>✓ №${set.set_number} · ${loadPresentation(set).text} × ${set.reps}</strong>
      <span class="small" data-training-sync role="status">${trainingSyncLabel()}</span></div>
      <button class="button secondary" type="button" data-correct-set="${set.set_id}">${uiText("Исправить", "Edit")}</button>`:
    `<a class="small" href="#/settings" data-training-sync role="status">${trainingSyncLabel()}</a>`}
  </div>`;
}
function refreshConnection() {
  const status=document.querySelector("[data-training-sync]");
  if (status) {
    status.textContent=trainingSyncLabel();
    if (status.matches("a")) status.parentElement.hidden=!state.syncQueue.length;
  }
  const markup = connectionMarkup();
  for (const element of document.querySelectorAll(".header-actions .connection,.workout-sheet .connection")) {
    if (element.outerHTML === markup) continue;
    if (document.activeElement !== element) {
      element.outerHTML = markup;
      continue;
    }
    const temporary = document.createElement("template");
    temporary.innerHTML = markup;
    const replacement = temporary.content.firstElementChild;
    element.innerHTML = replacement.innerHTML;
    element.title = replacement.title;
    element.className = replacement.className;
  }
}
function uiIcon(name) {
  const paths = {
    dashboard: '<path d="m3 10 9-7 9 7v10a1 1 0 0 1-1 1h-5v-8H9v8H4a1 1 0 0 1-1-1Z"/>',
    workout: '<path d="m6 6 12 12M4 9l5-5m6 16 5-5M2 7l5-5m10 20 5-5"/>',
    history: '<path d="M4 20V10m8 10V4m8 16v-7"/>',
    exercises: '<rect x="3" y="3" width="7" height="7" rx="2"/><rect x="14" y="3" width="7" height="7" rx="2"/><rect x="3" y="14" width="7" height="7" rx="2"/><rect x="14" y="14" width="7" height="7" rx="2"/>',
    settings: '<path d="M4 7h16M4 17h16"/><circle cx="9" cy="7" r="3"/><circle cx="15" cy="17" r="3"/>',
    "chevron-left": '<path d="m15 6-6 6 6 6"/>',
    "chevron-right": '<path d="m9 6 6 6-6 6"/>',
    pencil: '<path d="m4 16 12-12a2.83 2.83 0 0 1 4 4L8 20l-5 1 1-5Zm10-10 4 4"/>',
    trash: '<path d="M3 6h18M9 6V3h6v3M5 6l1 14q0 1 1 1h10q1 0 1-1l1-14m-9 4v7m4-7v7"/>',
    close: '<path d="m6 6 12 12M18 6 6 18"/>',
    arrow: '<path d="M4 12h16m-6-6 6 6-6 6"/>',
    check: '<path d="m5 12 4 4L19 6"/>'
  };
  return `<svg class="ui-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[name] || paths.arrow}</svg>`;
}

function navMarkup(activeRoute, placement) {
  const selected = activeRoute === "day" ? "dashboard" : ["progress", "session", "reports", "archive"].includes(activeRoute) ? "history" : activeRoute === "exercise" ? "exercises" : activeRoute;
  const items = [["dashboard", uiText("Сегодня", "Today")], ["workout", uiText("Тренировка", "Workout")], ["history", uiText("Прогресс", "Progress")], ["exercises", uiText("Упражнения", "Exercises")]];
  return `<nav class="${placement}" aria-label="${uiText("Основная навигация", "Main navigation")}">${items.map(([route, label]) => `<a class="nav-item ${selected === route ? "active" : ""}" ${selected === route ? 'aria-current="page"' : ""} href="#/${route}">${placement !== "top-nav" ? uiIcon(route) : ""}<span>${label}</span></a>`).join("")}</nav>`;
}

function progressNavigation(active) {
  return `<nav class="view-switch" aria-label="${uiText("Просмотр тренировок", "Workout history")}"><a href="#/history" ${active === "history" ? 'aria-current="page"' : ""}>${uiText("Журнал", "Journal")}</a><a href="#/progress" ${active === "progress" ? 'aria-current="page"' : ""}>${uiText("Аналитика", "Analytics")}</a><a href="#/reports" ${active === "reports" ? 'aria-current="page"' : ""}>${uiText("Отчёты", "Reports")}</a></nav>`;
}

function progressHeader(active, detail = "") {
  const headings = {
    history: [uiText("Твои тренировки", "Your workouts"), uiText("Журнал", "Journal")],
    progress: [uiText("Твои результаты", "Your progress"), uiText("Аналитика", "Analytics")],
    reports: [uiText("Твои итоги", "Your results"), uiText("Отчёты", "Reports")]
  };
  const [eyebrow, title] = headings[active];
  return `<header class="progress-header"><div class="section-cover section-masthead cover-${active}"><p class="eyebrow">${eyebrow}</p><div class="progress-title-row"><h1 class="screen-title">${title}</h1>${detail ? `<span class="small subtle">${escapeHtml(detail)}</span>` : ""}</div></div>${progressNavigation(active)}</header>`;
}

function timerRemainingSeconds() {
  const timer = state.currentWorkout?.timer;
  if (!timer?.active || !timer.endAt) return 0;
  return Math.max(0, Math.ceil((timer.endAt - Date.now()) / 1000));
}

function formatTimer(seconds) {
  const safeSeconds = Math.max(0, Number(seconds) || 0);
  const minutes = Math.floor(safeSeconds / 60);
  const remainder = safeSeconds % 60;
  return `${String(minutes).padStart(2, "0")}:${String(remainder).padStart(2, "0")}`;
}

function workoutElapsedSeconds() {
  const startedAt = Date.parse(state.currentWorkout?.started_at || "");
  if (!Number.isFinite(startedAt)) return 0;
  return Math.max(0, Math.floor((Date.now() - startedAt) / 1000));
}

function formatWorkoutElapsed(seconds) {
  const safeSeconds = Math.max(0, Number(seconds) || 0);
  const hours = Math.floor(safeSeconds / 3600);
  const minutes = Math.floor((safeSeconds % 3600) / 60);
  const remainder = safeSeconds % 60;
  return [hours, minutes, remainder]
    .map((value) => String(value).padStart(2, "0"))
    .join(":");
}

function updateWakeLockStatus() {
  const status = document.querySelector(".wake-lock-status");
  if (!status) return;
  status.classList.toggle("active", Boolean(wakeLockSentinel));
  status.textContent =
    wakeLockStatus === "active"
      ? uiText("Экран включён", "Screen stays on")
      : wakeLockStatus === "blocked"
        ? `${uiText("Экран не удерживается", "Screen lock is active")}${wakeLockErrorName ? ` · ${wakeLockErrorName}` : ""}`
        : wakeLockStatus === "unavailable"
          ? uiText("Управление экраном недоступно", "Screen control unavailable")
          : uiText("Включаем защиту экрана", "Keeping the screen on");
}

async function requestWakeLock({ pendingWorkout = false } = {}) {
  if (
    (!state.currentWorkout && !pendingWorkout) ||
    state.settings.keep_screen_awake === false ||
    document.visibilityState !== "visible" ||
    !navigator.wakeLock ||
    wakeLockSentinel ||
    wakeLockStatus === "pending"
  ) {
    if (!navigator.wakeLock) wakeLockStatus = "unavailable";
    return;
  }
  try {
    wakeLockStatus = "pending";
    wakeLockErrorName = "";
    updateWakeLockStatus();
    const sentinel = await navigator.wakeLock.request("screen");
    wakeLockSentinel = sentinel;
    wakeLockStatus = "active";
    sentinel.addEventListener(
      "release",
      () => {
        if (wakeLockSentinel === sentinel) {
          wakeLockSentinel = null;
          wakeLockStatus = "idle";
          updateWakeLockStatus();
        }
      },
      { once: true }
    );
    updateWakeLockStatus();
  } catch (error) {
    wakeLockStatus = "blocked";
    wakeLockErrorName = error?.name || "NotAllowedError";
    updateWakeLockStatus();
    console.warn("Screen Wake Lock unavailable:", error);
  }
}

async function releaseWakeLock() {
  const sentinel = wakeLockSentinel;
  wakeLockSentinel = null;
  wakeLockStatus = "idle";
  wakeLockErrorName = "";
  if (sentinel && !sentinel.released) await sentinel.release();
  updateWakeLockStatus();
}

function defaultRestSeconds() {
  return Number(state.settings.default_rest_seconds) || 120;
}

function audioStatusLabel() {
  if (state.settings.timer_sound_enabled === false) return uiText("Звук выключен", "Sound off");
  if (audioStatus === "ready") return uiText("Звук готов", "Sound ready");
  if (audioStatus === "recovering") return uiText("Восстанавливаем звук", "Restoring sound");
  if (audioStatus === "unavailable") return uiText("Web Audio недоступен", "Web Audio unavailable");
  if (audioStatus === "needs_interaction") {
    return uiText("Звук восстановится при следующем действии", "Sound will resume on the next tap");
  }
  return uiText("Звук включится автоматически", "Sound will start automatically");
}

function updateAudioStatus() {
  const status = document.querySelector("#timer-audio-status");
  if (!status) return;
  status.textContent = audioStatusLabel();
  status.classList.toggle("active", audioStatus === "ready");
}

function timerPanelMarkup() {
  const timer=state.currentWorkout.timer || {};
  return `<section class="workout-clocks timer-panel${timer.active ? " resting" : timer.done ? " done" : ""}" aria-label="${uiText("Время тренировки и отдыха", "Workout and rest timers")}">
    <button class="clock-readout rest-readout" id="rest-clock-trigger" type="button" aria-haspopup="dialog" aria-controls="rest-controls" data-open-rest-controls><span id="rest-clock-label">${timer.done?uiText("Отдых закончен", "Rest complete"):timer.active?uiText("Отдых", "Rest"):uiText("Пресет отдыха", "Rest preset")}</span><strong id="timer-clock">${formatTimer(timer.active?timerRemainingSeconds():timer.done?0:defaultRestSeconds())}</strong></button>
    <div class="clock-readout elapsed-readout"><span>${uiText("Тренировка", "Workout")}</span><strong id="workout-elapsed">${formatWorkoutElapsed(workoutElapsedSeconds())}</strong></div>
    <div class="clock-actions"><button class="button secondary" type="button" data-timer-adjust="30" aria-label="${uiText("Добавить 30 секунд отдыха", "Add 30 seconds of rest")}">+30 ${uiText("с", "s")}</button>
      <button class="button secondary" type="button" data-timer-stop ${timer.active ? "" : "hidden"}>${uiText("Стоп", "Stop")}</button>
      <button class="button secondary" type="button" id="open-rest-controls" data-open-rest-controls aria-haspopup="dialog" aria-label="${uiText("Управление отдыхом", "Rest controls")}">⋯</button>
      <button class="button secondary" type="button" id="finish-workout" data-finish-workout>${uiText("Завершить", "Finish")}</button></div>
    </section>
    <dialog id="rest-controls" class="card rest-dialog" aria-labelledby="rest-controls-title">
      <h2 id="rest-controls-title">${uiText("Управление отдыхом", "Rest controls")}</h2>
      <div class="timer-controls"><button class="button" type="button" data-timer-preset="${defaultRestSeconds()}" id="start-rest-control">${timer.active?uiText("Заново", "Restart"):uiText("Начать", "Start")}</button>
        <button class="button secondary" type="button" data-timer-adjust="30">+30 ${uiText("сек", "sec")}</button>
        <button class="button secondary" type="button" data-timer-adjust="-30">−30 ${uiText("сек", "sec")}</button>
        <button class="button secondary" type="button" data-timer-stop ${timer.active ? "" : "hidden"}>${uiText("Стоп", "Stop")}</button></div>
      <form id="rest-preset-form" class="rest-preset-form">
        <label for="rest-preset">${uiText("Отдых по умолчанию, секунд", "Default rest, seconds")}</label>
        <input class="gym-control" id="rest-preset" name="seconds" type="number" inputmode="numeric" min="1" max="3600" value="${defaultRestSeconds()}" required />
        <button class="button secondary" type="submit">${uiText("Сохранить время", "Save time")}</button>
        <span role="status" id="rest-preset-status"></span>
      </form>
      <p class="inline-note"><span class="wake-lock-status">${wakeLockSentinel?uiText("Экран включён", "Screen stays on"):uiText("Экран по настройкам устройства", "Follow device settings")}</span> · <span id="timer-audio-status">${audioStatusLabel()}</span></p>
      ${!wakeLockSentinel && "wakeLock" in navigator ? uiText("<button class=\"button secondary\" type=\"button\" data-wake-lock-retry>Не выключать экран</button>", "<button class=\"button secondary\" type=\"button\" data-wake-lock-retry>Keep screen on</button>") : ""}
      <form method="dialog"><button class="button secondary" autofocus>${uiText("Готово", "Done")}</button></form>
    </dialog>`;
}
let draftTimer;
let draftDirty=false;
let draftRevision=0;
let activePlanDisclosure;
let planEditSessionId = null;
let chartTableOpen=false;
function captureWorkoutDraft() {
  const form=document.querySelector("#add-set-form");
  if (!form || form.dataset.skipDraft || !draftDirty) return;
  const data=new FormData(form);
  workoutDrafts.set(form.dataset.draftKey,{
    weight:data.get("weight"), reps:data.get("reps"), notes:data.get("notes"), rpe:data.get("rpe"),
    weightBasis: data.get("weight-basis"), extraOpen:form.querySelector("details")?.open
  });
}
async function flushDraft() {
  clearTimeout(draftTimer);
  if (!draftDirty) return;
  const form=document.querySelector("#add-set-form");
  if (!form || form.dataset.skipDraft) return;
  captureWorkoutDraft();
  const key=form.dataset.draftKey;
  const revision=draftRevision;
  await putOne("workout_drafts",{key,value:workoutDrafts.get(key),updated_at:Date.now()});
  if (revision===draftRevision) draftDirty=false;
}
function scheduleDraft() {
  draftRevision+=1;
  draftDirty=true;
  captureWorkoutDraft();
  clearTimeout(draftTimer);
  draftTimer=setTimeout(()=>flushDraft().catch(handleError),300);
}

function captureJournalState() {
  const dateInput = document.querySelector("#journal-day");
  const tools=document.querySelector(".journal-picker");
  if (tools) {
    journalUi.dateOpen=tools.open;
    if (!wideJournal.matches) journalUi.compareOpen=!!document.querySelector(".journal-compare[open]");
  }
  if (dateInput) journalUi.day = dateInput.value;
  document.querySelectorAll(".journal-month[data-month]").forEach((month) => {
    journalUi.openMonths[month.open ? "add" : "delete"](month.dataset.month);
    const summary = month.querySelector(".month-stats-details");
    journalUi.openSummaries[summary?.open ? "add" : "delete"](month.dataset.month);
  });
}

let focusedSetLink = null;

function render() {
  if (historyRestorePending) {
    renderHistoryRestore();
    return;
  }
  captureWorkoutDraft();
  if (draftDirty && !isSavingSet) flushDraft().catch(()=>{});
  captureJournalState();
  const workoutId = state.currentWorkout?.session_id;
  const lastPlan = document.querySelector(".plan-manager");
  if (lastPlan && lastPlan.dataset.planSession === workoutId) {
    activePlanDisclosure = { sessionId: workoutId, open: lastPlan.open };
  } else if (activePlanDisclosure?.sessionId !== workoutId) {
    activePlanDisclosure = undefined;
  }
  if (planEditSessionId !== workoutId) planEditSessionId = null;
  const restWasOpen=document.querySelector("#rest-controls")?.open;
  const preset=document.querySelector("#rest-preset");
  const restDraft=restWasOpen && preset && preset.value !== preset.defaultValue ? preset.value : null;
  const sectionsWereOpen=document.querySelector("#workout-sections")?.open;
  document.querySelectorAll("details[data-training-plan]").forEach((plan) => {
    openTrainingPlans[plan.open ? "add" : "delete"](plan.dataset.trainingPlan);
  });
  captureReportDraft();
  const setDisclosure = document.querySelector("#comparison-source-sets");
  if (setDisclosure) analyticsUi.comparisonSetsOpen = setDisclosure.open;
  const chartDisclosure=document.querySelector(".chart-data");
  if (chartDisclosure) chartTableOpen=chartDisclosure.open;
  const focused = document.activeElement;
  const focusAttributes=["data-analytics-period","data-analytics-metric","data-exercise-period","data-exercise-mode","data-timer-adjust","data-select-exercise","data-move-exercise","data-direction"];
  const focusAttrs=focusAttributes.filter(name=>focused?.hasAttribute(name))
    .map(name=>`[${name}="${CSS.escape(focused.getAttribute(name))}"]`).join("");
  const selector=focused?.id&&focused?.matches("button,select,summary")?`#${CSS.escape(focused.id)}`:focusAttrs;
  const focusState = focused?.id && focused.matches("input, textarea") ? { id: focused.id, key: focused.closest("form")?.dataset.draftKey, start: focused.selectionStart, end: focused.selectionEnd } : null;
  const [requestedRoute, id, child, setId] = routeParts();
  const route = requestedRoute === "archive" && fitnessJournal.visible ? "history" : requestedRoute;
  if (route !== requestedRoute) history.replaceState(null,"","#/history");
  const routeClass = /^[a-z]+$/.test(route) ? `route-${route}` : "route-unknown";
  let content;

  if (analyticsChart) {
    analyticsChart.destroy();
    analyticsChart = null;
  }
  progressChart = null;
  if (exerciseAnalyticsChart) {
    exerciseAnalyticsChart.destroy();
    exerciseAnalyticsChart = null;
  }

  if (route === "dashboard") content = dashboardView();
  else if (route === "exercises") content = exercisesView();
  else if (route === "exercise") content = exerciseDetailView(exerciseHistoryId(id));
  else if (route === "workout") content = workoutView();
  else if (route === "history") content = historyView();
  else if (route === "archive") content = archiveView(fitnessArchive,archiveFilters,escapeHtml);
  else if (route === "progress") content = id === "calendar" ? activityMonthView(child) : progressView();
  else if (route === "reports") content = reportsView(reportState(), nowInMoscow().date, id, progressHeader("reports"));
  else if (route === "session") content = sessionDetailView(id, child === "set" ? setId : null, child);
  else if (route === "day") content = dayView(id, child);
  else if (route === "settings") content = settingsView();
  else content = notFoundView();

  app.innerHTML = `
    <div class="app-shell ${routeClass}">
      <header class="app-header ${route==="workout" && state.currentWorkout?"timed-header":""}">
        <div class="header-bar"><a class="brand" href="#/dashboard" aria-label="${uiText("Gym, на главную", "Gym, home")}">
          <span class="brand-mark">G</span>
          <strong>Gym</strong>
        </a>
        ${navMarkup(route, "top-nav")}
        <div class="header-actions">${connectionMarkup()}<a href="#/settings" class="settings-link ${route === "settings" ? "active" : ""}" aria-label="${uiText("Настройки", "Settings")}" ${route === "settings" ? 'aria-current="page"' : ""}>${uiIcon("settings")}</a></div>
        </div>
        ${route==="workout" && state.currentWorkout ? timerPanelMarkup() : ""}
      </header>
      <main class="app-main"><button type="button" id="pwa-notice" class="button secondary" hidden></button>${content}</main>
      ${navMarkup(route, "bottom-nav")}
    </div>
  `;

  wireCommonActions();
  applyPwaNotice();
  observeChrome();
  if (restWasOpen && document.querySelector("#rest-controls")) {
    if (restDraft !== null) document.querySelector("#rest-preset").value = restDraft;
    document.querySelector("#rest-controls").showModal();
  }
  if (sectionsWereOpen && document.querySelector("#open-workout-sections")?.offsetWidth) document.querySelector("#workout-sections").showModal();
  wireProgressTools();
  if (route === "reports") wireReports({ state:reportState(), today: nowInMoscow().date, rerender: render, saveSetting: saveSettingAndQueue, reload: reloadState, sync: syncPending, toast: showToast, error: handleError });
  if (route === "dashboard") wireDashboard();
  if (route === "exercises") wireExercises();
  if (route === "exercise") wireExerciseDetail(exerciseHistoryId(id));
  if (route === "workout") wireWorkout();
  if (route === "history") wireJournal();
  if (route === "archive") wireArchiveView(archiveFilters,render);
  if (route === "progress" && id === "calendar") wireActivityMonth();
  else if (route === "progress") wireHistory();
  if (route === "settings") wireSettings();
  if (route === "session") wireSession();
  wireSetDeletion();
  updateTimerClock();
  if (focusState) {
    const target = document.getElementById(focusState.id);
    if (target && target.closest("form")?.dataset.draftKey === focusState.key) {
      target.focus({ preventScroll: true });
      if (typeof target.setSelectionRange === "function" && focusState.start !== null) target.setSelectionRange(focusState.start, focusState.end);
    }
  }
  if (selector) document.querySelector(selector)?.focus({preventScroll:true});
  const linkedSet = app.querySelector("[data-linked-report-set]");
  if (!linkedSet) focusedSetLink = null;
  else if (focusedSetLink !== location.hash) {
    const link = focusedSetLink = location.hash;
    requestAnimationFrame(() => {
      if (location.hash !== link) return;
      const row = app.querySelector("[data-linked-report-set]");
      row?.focus({ preventScroll: true });
      row?.scrollIntoView({ block: "center", behavior: "instant" });
    });
  }
  // ResizeObserver measures the new chrome after layout, before paint.
  if (!chromeObserver) updateKeyboardInset();
}

// Include only completed sessions in the two matching 28-day windows.
function dashboardRhythm(today, sessions, plan) {
  const since=days => new Date(Date.parse(today+"T00:00:00Z")-days*86400000).toISOString().slice(0,10);
  const start=since(27), previous=since(55);
  const dates=new Set(), before=new Set();
  const groups=new Set(plan.map(ex=>exerciseCatalogGroup(ex.exercise_id)));
  const last=new Map();
  let count=0;
  for (const session of sessions) {
    const day=session.local_date;
    if (day>today || day<previous || isLegacyFitnessPoint(session)) continue;
    const rows=setsForSession(session.session_id).filter(set=>!set.pending_delete);
    if (!rows.length) continue;
    if (day<start) { before.add(day); continue; }
    dates.add(day);
    count++;
    for (const row of rows) {
      const group=exerciseCatalogGroup(row.exercise_id);
      if (group && groups.has(group) && (!last.has(group) || last.get(group).local_date<day)) last.set(group,session);
    }
  }
  if (!count) return "";
  return `<details class="week-insights">
    <summary>${uiText("За 4 недели", "Last 4 weeks")} · ${count} ${workoutNoun(count)}</summary>
    <p>${dates.size} ${russianPlural(dates.size,uiText("день с подходами", "training day"),uiText("дня с подходами", "training days"),uiText("дней с подходами", "training days"))}${before.size?uiText(" · за предыдущие 4 недели — ", " · previous 4 weeks ")+before.size:""}</p>
    ${last.size ? `<span class="small subtle">${uiText("Группы из плана · последнее занятие", "Planned muscles · last trained")}</span>
      ${[...last].map(([group,row])=>`<a href="#/session/${encodeURIComponent(row.session_id)}"><span>${escapeHtml(uiLabel(group))}</span><strong>${escapeHtml(formatDate(row.local_date))} ↗</strong></a>`).join("")}`:""}
  </details>`;
}

function dashboardView() {
  const sessions = state.sessions.filter(session => !session.pending_delete && session.session_id !== state.currentWorkout?.session_id);
  const latest = sessions[0];
  const earlierSessions = sessions.slice(1, 4);
  const latestSummary = latest ? sessionSummary(latest.session_id) : null;
  const today = nowInMoscow().date;
  const week = weekActivity(today, sessions);
  const weekCount = week.reduce((sum, day) => sum + day.sessions.length, 0);
  const templates = trainingPlans();
  const preferredTemplate = dashboardTemplateId || state.settings.last_template_id;
  const template = preferredTemplate === "free" ? null : templates.find(item => item.id === preferredTemplate) || templates[0];
  const templateId = template?.id || "free";
  const planExercises = statisticsExerciseIds(state.currentWorkout?.selected_exercise_ids || template?.exercise_ids || [])
    .map(exerciseById).filter(Boolean);
  return `
    <section class="screen dashboard-screen">
      <div class="dashboard-heading"><p class="eyebrow">${escapeHtml(formatDate(today))}</p>
      <h1 class="screen-title">${uiText("Сегодня", "Today")}</h1></div>
      <div class="dashboard-layout">
        <section class="hero-card dashboard-start section-cover cover-today">
          <div class="section-heading"><span class="badge">${state.currentWorkout ? uiText("Тренировка идёт", "Workout in progress") : uiText("Твой план", "Your plan")}</span>${uiIcon("workout")}</div>
          <div class="dashboard-plan-body"><div class="dashboard-plan-action">
          <h2>${escapeHtml(workoutTitle(state.currentWorkout) || uiTitle(template) || uiText("Свободная тренировка", "Free workout"))}</h2>
          <p>${state.currentWorkout ? `${setsForSession(state.currentWorkout.session_id).length} ${russianPlural(setsForSession(state.currentWorkout.session_id).length, uiText("подход записан", "set saved"), uiText("подхода записано", "sets saved"), uiText("подходов записано", "sets saved"))}. ${uiText("Продолжим с того же места.", "Pick up where you left off.")}` : template && uiTheme() && !template.personal ? `${planExercises.length} ${russianPlural(planExercises.length,uiText("упражнение","exercise"),uiText("упражнения","exercises"),uiText("упражнений","exercises"))}` : template ? escapeHtml(template.personal ? template.description : uiLabel(template.description) || [...new Set(planExercises.map(exercise => exerciseCatalogGroup(exercise.exercise_id)))].join(", ")) : uiText("Собери свой план из каталога упражнений.", "Build a workout from the exercise library.")}</p>
          ${!state.currentWorkout ? `<label class="dashboard-plan-label" for="dashboard-template">${uiTheme() ? uiText("Сменить план","Change plan") : uiText("Твой план", "Your plan")}</label><select class="gym-control" id="dashboard-template">${templates.map((item) => `<option value="${escapeHtml(item.id)}" ${templateId === item.id ? "selected" : ""}>${escapeHtml(uiTitle(item))} · ${catalogExerciseIds(item.exercise_ids).length} ${russianPlural(catalogExerciseIds(item.exercise_ids).length, uiText("упражнение", "exercise"), uiText("упражнения", "exercises"), uiText("упражнений", "exercises"))}</option>`).join("")}<option value="free" ${templateId === "free" ? "selected" : ""}>${uiText("Свободная тренировка", "Free workout")}</option></select>` : ""}
          <div class="button-row">${state.currentWorkout ? `<a class="button full" href="#/workout">${uiText("Продолжить", "Resume")} ${uiIcon("arrow")}</a>` : template ? `<button class="button full" type="button" data-start-template="${template.id}" ${state.exercises.length && state.capability?.uuid_creation ? "" : "disabled"}>${uiText("Начать тренировку", "Start workout")} ${uiIcon("arrow")}</button>` : `<a class="button full" href="#/workout">${uiText("Выбрать упражнения", "Choose exercises")} ${uiIcon("arrow")}</a>`}</div>
          <a class="text-link" href="#/workout">${state.currentWorkout ? uiText("Открыть текущий план", "Open current plan") : uiText("Посмотреть все планы", "View all plans")}</a>
          </div></div>
        </section>
        ${planExercises.length ? `<section class="dashboard-program" aria-labelledby="dashboard-program-title">
          <div class="section-heading"><h2 id="dashboard-program-title">${uiText("В программе", "Workout plan")}</h2><span class="small subtle">${planExercises.length} ${russianPlural(planExercises.length, uiText("упражнение", "exercise"), uiText("упражнения", "exercises"), uiText("упражнений", "exercises"))}</span></div>
          <ol>${planExercises.map((exercise) => `<li>
            <a href="#/exercise/${encodeURIComponent(exercise.exercise_id)}">
              ${exerciseMediaMarkup(exercise)}
              <span class="dashboard-program-copy"><span>${escapeHtml(uiLabel(exerciseCatalogGroup(exercise.exercise_id)))}</span><strong>${escapeHtml(uiExercise(exercise))}</strong></span>
            </a>
          </li>`).join("")}</ol>
        </section>` : ""}
        <div class="dashboard-summary">
        <section class="card week-card">
          <div class="section-heading"><h2>${uiText("Эта неделя", "This week")}</h2><a class="text-link week-calendar-link" href="${calendarHref()}">${uiText("Календарь", "Calendar")} ${uiIcon("arrow")}</a></div>
          ${weekDial(week,weekCount,workoutNoun(weekCount))}
          <p class="week-total"><strong>${weekCount}</strong> ${workoutNoun(weekCount)}</p>
          <div class="week-strip">${week.map((day) => {
            const href = weekDayHref(day);
            const tag = href ? "a" : "div";
            return `<${tag} class="week-day ${day.today ? "today" : ""} ${day.sessions.length ? "trained" : ""} ${day.future ? "future" : ""}" ${href ? `href="${href}"` : ""} aria-label="${formatDate(day.date)}: ${day.sessions.length} ${workoutNoun(day.sessions.length)}${day.today ? uiText(", сегодня", ", today") : ""}${href ? uiText(", открыть в календаре", ", open calendar") : ""}"><span>${day.label}</span><strong>${day.sessions.length>1 ? `<span class="day-count">${day.sessions.length}</span>` : day.sessions.length ? uiIcon("check") : day.day}</strong></${tag}>`;
          }).join("")}</div>
          ${dashboardRhythm(today,sessions,planExercises)}
        </section>
        <section class="card dashboard-latest">
          <div class="section-heading"><h2>${uiText("Последняя тренировка", "Last workout")}</h2>${latest ? `<a class="text-link" href="#/session/${latest.session_id}">${uiText("Открыть", "Open")} ${uiIcon("arrow")}</a>` : ""}</div>
          ${latest ? `<p class="latest-date">${formatDate(latest.local_date)}</p><div class="card-stats"><div class="card-stat"><strong>${latestSummary.setCount}</strong><span>${russianPlural(latestSummary.setCount, uiText("подход", "set"), uiText("подхода", "sets"), uiText("подходов", "sets"))}</span></div><div class="card-stat"><strong>${latestSummary.exerciseCount}</strong><span>${russianPlural(latestSummary.exerciseCount, uiText("упражнение", "exercise"), uiText("упражнения", "exercises"), uiText("упражнений", "exercises"))}</span></div><div class="card-stat"><strong>${timeSpentLabel(latestSummary.duration.seconds, latestSummary.duration.estimated)}</strong><span>${uiText("время в зале", "time in gym")}</span></div></div>` : uiText("<p>Начни тренировку, чтобы сохранить первый результат.</p>", "<p>Start a workout to log your first set.</p>")}
          ${earlierSessions.length ? `
            <ul class="dashboard-recent" aria-label="${uiText("Предыдущие тренировки", "Previous workouts")}">
              ${earlierSessions.map(session => `
                <li>
                  <a href="#/session/${encodeURIComponent(session.session_id)}">
                    <span>${formatDate(session.local_date)}</span>
                    ${session.local_start_time ? `<span class="small subtle">${escapeHtml(session.local_start_time.slice(0, 5))}</span>` : ""}
                    ${uiIcon("arrow")}
                  </a>
                </li>`).join("")}
            </ul>` : ""}
        </section>
        <a class="card dashboard-progress" href="#/progress"><div>${uiIcon("history")}<h2>${uiText("Как меняются результаты", "Your progress")}</h2><p>${uiText("Рабочие веса, рекорды и динамика по упражнениям", "Working weights, personal bests and trends by exercise")}</p></div>${uiIcon("arrow")}</a>
        </div>
      </div>
      ${deferredInstallPrompt ? uiText("<button class=\"button secondary install-action\" type=\"button\" id=\"install-app\">Установить приложение</button>", "<button class=\"button secondary install-action\" type=\"button\" id=\"install-app\">Install app</button>") : ""}
    </section>`;
}

function exercisesView() {
  return `
    <section class="screen exercises-screen">
      <header class="section-cover section-masthead cover-exercises">
        <p class="eyebrow">${uiText("База упражнений", "Exercise library")}</p>
        <h1 class="screen-title">${uiText("Упражнения", "Exercises")}</h1>
      </header>
      <section class="section exercise-directory-controls" aria-label="${uiText("Фильтры упражнений", "Exercise filters")}">
        <div class="segmented-control exercise-directory-scope" role="group" aria-label="${uiText("Каталог упражнений", "Exercise library")}">
          <button type="button" data-exercise-directory="mine">${uiText("Мои", "Mine")}</button>
          <button type="button" data-exercise-directory="all">${uiText("Все", "All")}</button>
        </div>
        <input class="search" id="exercise-search" type="search" aria-label="${uiText("Найти упражнение", "Find exercise")}" placeholder="${uiText("Название на русском или английском", "Search in English or Russian")}" autocomplete="off" />
        <label class="analytics-select">${uiText("Мышцы", "Muscles")}
          <select class="gym-control" id="exercise-group"><option value="">${uiText("Все группы", "All groups")}</option>${catalogOptions(directoryIndex().groups)}</select>
        </label>
        <label class="analytics-select">${uiText("Оборудование", "Equipment")}
          <select class="gym-control" id="exercise-equipment"><option value="">${uiText("Любое", "Any")}</option>${catalogOptions(directoryIndex().equipment)}</select>
        </label>
      </section>
      <p class="small subtle" id="exercise-result-count" role="status"></p>
      <section class="section exercise-directory-list" id="exercise-list" aria-label="${uiText("Упражнения", "Exercises")}"></section>
      <div class="empty-state" id="exercise-search-empty" hidden>${uiText("Ничего не найдено.", "No matches.")}</div>
      <button class="button secondary" id="more-exercises" type="button" hidden>${uiText("Показать ещё", "Show more")}</button>
    </section>
  `;
}

const muscleGroupColors = {
  "Грудь": "amber", "Спина": "steel", "Плечи": "steel", "Трапеции": "steel",
  "Бицепс": "violet", "Трицепс": "violet", "Предплечья": "violet", "Руки": "violet",
  "Пресс": "teal", "Поясница": "teal",
  "Квадрицепсы": "sand", "Задняя поверхность бедра": "sand", "Ягодицы": "sand", "Ноги": "sand",
  "Икры": "sand", "Приводящие мышцы бедра": "sand", "Отводящие мышцы бедра": "sand", "Передняя поверхность голени": "sand"
};

function exerciseMediaMarkup(exercise, onlyWithImage = false) {
  const image = exerciseImageUrl(exercise.exercise_id);
  if (onlyWithImage && !image) return "";
  return `<span class="exercise-media" aria-hidden="true">
    ${uiIcon("workout")}
    ${image ? `<img data-exercise-image src="${escapeHtml(image)}" alt="" loading="lazy" decoding="async">` : ""}
  </span>`;
}

function exerciseImageCreditMarkup(exerciseId) {
  const credit = exerciseImageCredit(exerciseId);
  if (!credit) return "";
  return `<p class="exercise-image-credit small subtle">
    <a href="${escapeHtml(credit.original)}" rel="noreferrer">${escapeHtml(credit.title || uiText("Иллюстрация wger", "wger illustration"))}</a>
    · ${escapeHtml(credit.author)}
    · <a href="${escapeHtml(credit.licenseUrl)}" rel="noreferrer">${escapeHtml(credit.license)}</a>
    · ${uiText("Размер и формат адаптированы для Gym", "Size and format adapted for Gym")}
  </p>`;
}

function exerciseCardMarkup(exercise, { showStats, hasHistory }) {
  const summary = showStats && hasHistory ? exerciseSummary(exercise.exercise_id) : null;
  const setCount = summary?.sets.length ?? 0;
  return `
    <a class="card interactive exercise-card" href="#/exercise/${encodeURIComponent(exercise.exercise_id)}">
      <div class="exercise-card-intro">
        ${exerciseMediaMarkup(exercise)}
        <div class="exercise-card-copy">
          <h3>${escapeHtml(uiExercise(exercise))}</h3>
          <p class="small subtle exercise-english" lang="en" ${inEnglish() ? "hidden" : ""}>${escapeHtml(exercise.exercise_name_en)}</p>
          <p class="small subtle exercise-equipment">${escapeHtml(uiLabel(equipmentLabel(exercise.equipment_type)))}</p>
        </div>
      </div>
      ${showStats ? `<div class="card-stats">
        <div class="card-stat"><strong>${setCount}</strong><span>${russianPlural(setCount, uiText("подход", "set"), uiText("подхода", "sets"), uiText("подходов", "sets"))}</span></div>
        <div class="card-stat"><strong>${setCount ? `${formatNumber(summary.bestWeight)} ${uiText("кг", "kg")}` : "—"}</strong><span>${uiText("лучший вес", "best weight")}</span></div>
        <div class="card-stat"><strong>${summary?.lastDate ? formatDate(summary.lastDate, true) : "—"}</strong><span>${uiText("последний раз", "last time")}</span></div>
      </div>` : ""}
    </a>
  `;
}

function progressPercentMarkup(value) {
  if (!Number.isFinite(Number(value))) {
    return uiText("<span class=\"analytics-delta neutral\">нет сравнения</span>", "<span class=\"analytics-delta neutral\">no comparison</span>");
  }
  const rounded = Math.round(Number(value));
  const sign = rounded > 0 ? "+" : "";
  const className = rounded > 0 ? "positive" : rounded < 0 ? "negative" : "neutral";
  return `<span class="analytics-delta ${className}">${sign}${rounded}%</span>`;
}

function calendarChartData(points, datasets) {
  const timestamps = points.map(chartTimestamp);
  return { datasets:datasets.map(dataset=>({
    ...dataset,data:dataset.data.map((value,index)=>({x:timestamps[index],y:value}))
  })) };
}

function calendarChartAxis(range) {
  const {min,max}=chartAxisDates(range);
  return {
    type:"linear", min, max, offset:false,
    grid:{display:false},
    ticks:{color:chartColor("#a7a9b0"),font:responsiveChartFont,maxRotation:0, count:5, maxTicksLimit:5,
      callback(value) {
        const days=(this.max-this.min)/86400000;
        const iso=new Date(+value+10800000).toISOString();
        if (days>=1825) return iso.slice(0,4);
        if (days>366) return iso.slice(5,7)+"."+iso.slice(2,4);
        if (days>1) return iso.slice(8,10)+"."+iso.slice(5,7);
        return iso.slice(11,16);
      }},
    border:{color:chartColor("#35373c")}
  };
}

function factLine(count, canvas, radius) {
  return {
    ...chartInk(count, canvas.parentElement.clientWidth, radius), pointHoverRadius:7,
    backgroundColor:chartColor("#ffb547"),pointBackgroundColor:chartColor("#ffb547"),tension:0,order:0
  };
}

function averageLine(values) {
  return {
    label:uiText("Среднее за 3 тренировки", "3-workout average"),data:movingAverage(values,3),
    borderColor:chartColor("#8aa7d2"),borderWidth:1.25,borderDash:[6,5],
    pointRadius:0,pointHoverRadius:0,tension:0,order:2
  };
}

function strengthReading(point) {
  if (point.e1rm == null) return "—";
  return `${formatNumber(point.e1rm)} ${uiText("кг", "kg")}${point.e1rmBasis ? " " + uiLabel(point.e1rmBasis) : uiText(" · база не указана", " · basis unknown")}`;
}

let deferredTable;
function chartDataMarkup(points, columns, sectionName) {
  if (!points.length) return "";
  deferredTable=()=>chartTableBody(points,columns,sectionName);
  return `<details class="chart-data" ${chartTableOpen?"open":""}><summary>${uiText("Данные графика", "Chart data")}</summary>${chartTableOpen?deferredTable():""}</details>`;
}
app.addEventListener("toggle",event=>{
  const details=event.target;
  if (!details.matches?.(".chart-data") || !details.isConnected) return;
  chartTableOpen=details.open;
  if (chartTableOpen && !details.querySelector("table") && deferredTable) details.insertAdjacentHTML("beforeend",deferredTable());
},true);
function chartTableBody(points, columns, sectionName) {
  if (!points.length) return "";
  const labels=chartSessionLabels(points);
  return `<div class="chart-data-scroll" tabindex="0" role="region" aria-label="${escapeHtml(sectionName)}">
    <table><thead><tr><th scope="col">${uiText("Дата и время", "Date and time")}</th>${columns.map(column=>`<th scope="col">${escapeHtml(column[0])}</th>`).join("")}</tr></thead>
    <tbody>${points.map((point,index)=>`<tr><th scope="row"><a href="#/session/${encodeURIComponent(point.sessionId)}">${escapeHtml(labels[index])}</a></th>${columns.map(column=>`<td>${escapeHtml(column[1](point))}</td>`).join("")}</tr>`).join("")}</tbody></table>
    </div>`;
}
let chartRequest;
function needChart(canvas, callback) {
  if (!chartRequest) {
    chartRequest=new Promise((resolve,reject)=>{
      const script=document.createElement("script");
      script.src=new URL("./vendor/chart.umd.js",import.meta.url);
      script.onload=()=>window.Chart?resolve():reject(new Error("Chart unavailable"));
      script.onerror=()=>{script.remove();reject(new Error("Chart unavailable"));};
      document.head.append(script);
    }).catch(error=>{chartRequest=null;throw error;});
  }
  const message=canvas.parentElement.previousElementSibling;
  if (message?.classList.contains("chart-message")) message.textContent=uiText("Загружаем график…", "Loading chart…");
  chartRequest.then(()=>{
    if (!canvas.isConnected) return;
    if (message?.classList.contains("chart-message")) message.textContent="";
    if (!window.Chart.getChart(canvas)) callback();
  }).catch(()=>{
    if (!canvas.isConnected || !message?.classList.contains("chart-message")) return;
    message.textContent=uiText("График недоступен. Точные значения есть в таблице. ", "Chart unavailable. See the table for exact values. ");
    const retry=document.createElement("button");
    retry.className="button secondary";retry.textContent=uiText("Повторить", "Retry");
    retry.addEventListener("click",()=>needChart(canvas,callback),{once:true});
    message.append(retry);
  });
}

function exerciseProgressMarkup(exercise, metricProfile) {
  const { minimumDate, range, series } = exerciseAnalyticsContext(
    exercise.exercise_id
  );
  const e1rmEnabled = metricProfile.e1rmEnabled !== false || series.some(point => point.e1rm !== null);
  const summary = exerciseProgressSummary(series, e1rmEnabled);
  const records = topExerciseSessions(series, e1rmEnabled);
  const mode = exerciseAnalyticsUi.mode;
  const strengthKey = e1rmEnabled ? "e1rm" : "bestWeight";
  const chartPoints =
    mode === "intervals"
      ? series.filter((point) => Number(point.intervalSeconds) > 0)
      : mode === "strength"
        ? series.filter((point) => Number(point[strengthKey]) > 0)
        : series;
  const strengthLabel = e1rmEnabled ? "e1RM" : uiText("рабочий вес", "working weight");
  const basis = uiLabel(recordedStrengthBasis(exercise.exercise_id));
  const strengthUnit = basis ? `${uiText("кг", "kg")} ${basis}` : uiText("кг", "kg");
  const modeContent = {
    strength: {
      eyebrow: uiText("Динамика силы", "Strength trend"),
      title: e1rmEnabled ? uiText("e1RM и рабочий вес", "e1RM and working weight") : uiText("Рабочий вес", "Working weight"),
      aria: `${uiText("Динамика силы по тренировкам для упражнения", "Strength by workout for")} ${uiExercise(exercise)}`,
      summary: [
        [uiText("Последнее значение", "Latest"), analyticsMetricValue(summary.currentStrength, strengthUnit)],
        [uiText("Рекорд", "Personal best"), analyticsMetricValue(summary.bestStrength, strengthUnit)],
        [uiText("Рабочий вес", "Working weight"), analyticsMetricValue(summary.bestWeight, uiText("кг", "kg"))]
      ],
      note: (e1rmEnabled
        ? uiText("Янтарная серия — сохранённый e1RM. Серая — рабочий вес.", "The main line shows saved e1RM. Grey shows working weight.")
        : uiText("Янтарная серия — максимальный эффективный вес.", "The main line shows the heaviest effective load.")) +
        (chartPoints.length > 1 ? uiText(" Пунктир — среднее за 3 тренировки.", " The dashed line is the 3-workout average.") : "")
    },
    volume: {
      eyebrow: uiText("Нагрузка", "Load"),
      title: uiText("Объём по тренировкам", "Volume by workout"),
      aria: `${uiText("Объём по тренировкам для упражнения", "Volume by workout for")} ${uiExercise(exercise)}`,
      summary: [
        [uiText("Последняя", "Latest"), analyticsMetricValue(summary.latestVolume, uiText("кг", "kg"))],
        [uiText("Пиковая", "Peak"), analyticsMetricValue(summary.bestVolume, uiText("кг", "kg"))],
        [uiText("Средняя", "Average"), analyticsMetricValue(summary.averageVolume, uiText("кг", "kg"))]
      ],
      note: uiText("Каждый столбец — суммарный объём упражнения в одной тренировке. В подсказке показаны подходы и лучший сет.", "Each bar shows total volume in one workout. Select a bar for sets and the best set.")
    },
    intervals: {
      eyebrow: uiText("Восстановление", "Recovery"),
      title: uiText("Интервалы между подходами", "Time between sets"),
      aria: `${uiText("Интервалы между подходами для упражнения", "Time between sets for")} ${uiExercise(exercise)}`,
      summary: [
        [uiText("Медиана", "Median"), formatDuration(summary.medianIntervalSeconds)],
        [uiText("Замеров", "Samples"), formatNumber(summary.intervalMeasurements)],
        [uiText("Тренировок", "Workouts"), formatNumber(summary.intervalSessions)]
      ],
      note: uiText("Точка — медианный интервал между подходами этого упражнения за тренировку. Учитываются только новые записи с точностью до секунды; старые минутные данные исключены.", "Each point is the median rest interval for this exercise. Only entries timed to the second are included.")
    }
  }[mode];
  const enoughChartData = chartPoints.length > 0;

  return `
    <section class="section exercise-progress-section">
      <div class="section-heading exercise-progress-title">
        <div>
          <p class="eyebrow">${uiText("Подробная аналитика", "Detailed analytics")}</p>
          <h2>${uiText("Прогресс", "Progress")}</h2>
        </div>
        <div class="analytics-period-dates small subtle">${chartDateRange(range)}</div>
      </div>

      <div class="exercise-progress-toolbar" aria-label="${uiText("Период прогресса упражнения", "Exercise progress period")}">
        <div class="segmented-control">
          ${ANALYTICS_PERIODS.map((period) => {
            const available = periodAvailability(
              period.id,
              minimumDate,
              nowInMoscow().date
            );
            return `
              <button
                type="button"
                data-exercise-period="${period.id}" aria-pressed="${exerciseAnalyticsUi.period === period.id}"
                class="${exerciseAnalyticsUi.period === period.id ? "active" : ""}"
                ${available ? "" : uiText("disabled title=\"Пока недостаточно данных\"", "disabled title=\"Not enough data yet\"")}
              >${period.label}</button>
            `;
          }).join("")}
        </div>
      </div>

      <div class="exercise-progress-kpis" aria-label="${uiText("Показатели упражнения за период", "Exercise metrics for this period")}">
        <div class="metric analytics-kpi">
          <span>${uiText("Текущий", "Current")} ${escapeHtml(strengthLabel)}</span>
          <strong>${summary.currentStrength == null ? "—" : formatNumber(summary.currentStrength)}</strong>
          <span class="small subtle">${summary.currentStrength == null ? uiText("нет данных", "no data") : escapeHtml(strengthUnit.trim())}</span>
        </div>
        <div class="metric analytics-kpi">
          <span>${uiText("Динамика силы", "Strength trend")}</span>
          <strong>${progressPercentMarkup(summary.strengthChangePercent)}</strong>
          <span class="small subtle">${uiText("среднее первых и последних 2–3 тренировок", "average of the first and last 2–3 workouts")}</span>
        </div>
        <div class="metric analytics-kpi">
          <span>${uiText("Лучший рабочий вес", "Best working weight")}</span>
          <strong>${formatNumber(summary.bestWeight)}</strong>
          <span class="small subtle">${uiText("кг за период", "kg this period")}</span>
        </div>
        <div class="metric analytics-kpi">
          <span>${uiText("Тренировки", "Workouts")}</span>
          <strong>${summary.sessions}</strong>
          <span class="small subtle">${uiText("с этим упражнением", "with this exercise")}</span>
        </div>
      </div>

      <div class="exercise-progress-layout">
        <div class="analytics-card card exercise-progress-chart-card">
          <div>
            <p class="eyebrow">${modeContent.eyebrow}</p>
            <h3>${modeContent.title}</h3>
          </div>
          <div class="metric-tabs exercise-progress-tabs" aria-label="${uiText("Метрика прогресса упражнения", "Exercise progress metric")}">
            ${Object.entries(EXERCISE_ANALYTICS_MODES).map(([key, item]) => `
              <button
                type="button"
                data-exercise-mode="${key}" aria-pressed="${mode === key}"
                class="${mode === key ? "active" : ""}"
              >${item.label}</button>
            `).join("")}
          </div>
          ${
            enoughChartData
              ? `
                <p class="chart-message" role="status"></p><div class="chart-container exercise-chart-container">
                  <canvas
                    id="exercise-progress-chart"
                    role="img"
                    aria-label="${escapeHtml(modeContent.aria)}"
                  ></canvas>
                </div>
                <div class="analytics-summary">
                  ${modeContent.summary.map(([label, value]) => `
                    <div><span>${label}</span><strong>${value}</strong></div>
                  `).join("")}
                </div>
                <p class="chart-note">${modeContent.note}</p>
              `
              : `<div class="empty-state compact">${
                  mode === "intervals"
                    ? uiText("Здесь появятся точные интервалы между подходами, если время записи известно с точностью до секунды.", "Rest intervals appear here for sets recorded to the second.")
                    : uiText("За выбранный период нет данных.", "No data in this period.")
                }</div>`
          }
          ${mode !== "intervals" ? uiText("<p class=\"inline-note\">Рабочие подходы определяются автоматически по серии весов.</p>", "<p class=\"inline-note\">Working sets are detected using the sequence of weights.</p>") : ""}
          ${chartDataMarkup(chartPoints,mode==="intervals"?[[uiText("Медиана интервалов", "Median interval"),point=>formatDuration(point.intervalSeconds)]]:
            mode==="volume"?[[uiText("Рабочий объём, кг", "Working volume, kg"),point=>formatNumber(point.volume)],[uiText("Рабочая серия, кг × повторы", "Working sets, kg × reps"),point=>seriesText(point.sets)]]:
            [[uiText("Рабочий вес, кг", "Working weight, kg"),point=>formatNumber(point.bestWeight)],[uiText("Рабочая серия, кг × повторы", "Working sets, kg × reps"),point=>seriesText(point.sets)],...(e1rmEnabled?[[uiText("Сохранённый e1RM", "Saved e1RM"), strengthReading]]:[])],
            uiText("Значения по упражнению", "Exercise data"))}
        </div>

        <div class="analytics-card card exercise-records-card">
          <div class="section-heading">
            <div>
              <p class="eyebrow">${uiText("Пики формы", "Peak performance")}</p>
              <h3>${uiText("Лучшие тренировки", "Best workouts")}</h3>
            </div>
            <span class="small subtle">${escapeHtml(strengthLabel)}</span>
          </div>
          ${
            records.length
              ? `<div class="exercise-record-list">
                  ${records.map((point, index) => {
                    const strength = e1rmEnabled ? point.e1rm : point.bestWeight;
                    return `
                      <a class="exercise-record-row" href="#/session/${encodeURIComponent(point.sessionId)}">
                        <span class="record-position">${index + 1}</span>
                        <div>
                          <strong>${formatDate(point.date)}</strong>
                          <span>${point.bestSet ? `${formatNumber(point.bestSet.weight)} ${uiText("кг ×", "kg ×")} ${point.bestSet.reps}` : `${point.setCount} ${uiText("подх.", "sets")}`}</span>
                        </div>
                        <strong>${formatNumber(strength)} ${uiText("кг", "kg")}</strong>
                      </a>
                    `;
                  }).join("")}
                </div>`
              : uiText("<div class=\"empty-state compact\">В выбранном периоде пока нет силовых данных.</div>", "<div class=\"empty-state compact\">No strength data in this period.</div>")
          }
        </div>
      </div>
    </section>
  `;
}

function exerciseDetailView(exerciseId) {
  const exercise = exerciseById(exerciseId);
  if (!exercise) return notFoundView(uiText("Упражнение не найдено", "Exercise not found"));
  const summary = exerciseSummary(exerciseId);
  const metricProfile = exerciseMetricProfile(exerciseId);
  const best = workingSets(summary.sets, classifyWarmups(state.sets, state.sessions))
    .map(set => ({ set, estimate: setStrengthEstimate(set) }))
    .filter(item => item.estimate !== null)
    .sort((a, b) => b.estimate - a.estimate ||
      Number(b.set.weight_effective_kg) - Number(a.set.weight_effective_kg))[0];
  const bestSet = best?.set;
  const byDate = groupBy(summary.sets, (set) => set.local_date);
  const basis = best ? uiLabel(recordedStrengthBasis(best.set.exercise_id)) : "";
  const e1rmLabel = basis ? `${uiText("лучший e1RM, кг", "best e1RM, kg")} ${basis}` : uiText("лучший e1RM, кг", "best e1RM, kg");

  return `
    <section class="screen exercise-detail-screen">
      <a class="back-link" href="#/exercises">← ${uiText("Все упражнения", "All exercises")}</a>
      <header class="exercise-detail-intro" data-muscle-color="${muscleGroupColors[exerciseCatalogGroup(exercise.exercise_id)] || "neutral"}">
        ${exerciseMediaMarkup(exercise)}
        <div>
          <p class="eyebrow">${escapeHtml(uiLabel(exerciseCatalogGroup(exercise.exercise_id)))} · ${escapeHtml(uiLabel(equipmentLabel(exercise.equipment_type)))}</p>
          <h1 class="screen-title">${escapeHtml(uiExercise(exercise))}</h1>
          <p class="screen-lead" lang="en" ${inEnglish() ? "hidden" : ""}>${escapeHtml(exercise.exercise_name_en)}</p>
          ${exerciseImageCreditMarkup(exercise.exercise_id)}
        </div>
      </header>

      <section class="section">
        <div class="stats-grid exercise-kpis">
          <div class="metric"><strong>${formatNumber(summary.bestWeight)}</strong><span>${uiText("лучший вес, кг", "best weight, kg")}</span></div>
          <div class="metric"><strong>${summary.bestOneRepMax == null ? "—" : formatNumber(summary.bestOneRepMax)}</strong><span>${escapeHtml(e1rmLabel)}</span></div>
          <div class="metric"><strong>${formatNumber(summary.totalVolume)}</strong><span>${uiText("объём, кг", "volume, kg")}</span></div>
        </div>
      </section>

      ${
        bestSet
          ? `
            <section class="section">
              <div class="section-heading"><h2>${uiText("Лучший подход", "Best set")}</h2></div>
              <div class="card">
                <div class="row-between">
                  <div>
                    <h3>${loadPresentation(bestSet).text} × ${bestSet.reps}</h3>${loadPresentation(bestSet).detail?`<p>${loadPresentation(bestSet).detail}</p>`:""}
                    <p>${formatDate(bestSet.local_date)} · e1RM ${formatNumber(best.estimate)} ${uiText("кг", "kg")}${basis ? ` ${escapeHtml(basis)}` : ""}</p>
                  </div>
                  <span class="status-badge">${formatNumber(bestSet.volume_kg)} ${uiText("кг", "kg")}</span>
                </div>
              </div>
            </section>
          `
          : ""
      }

      ${exerciseProgressMarkup(exercise, metricProfile)}

      <section class="section card-list">
        <div class="section-heading"><h2>${uiText("История по датам", "History by date")}</h2><span class="small subtle">${summary.sets.length} ${russianPlural(summary.sets.length, uiText("подход", "set"), uiText("подхода", "sets"), uiText("подходов", "sets"))}</span></div>
        ${
          [...byDate.entries()]
            .sort(([dateA], [dateB]) => dateB.localeCompare(dateA))
            .map(
              ([date, sets]) => `
                <details class="history-day" ${date === summary.lastDate ? "open" : ""}>
                  <summary>
                    <span>${formatDate(date)}</span>
                    <span class="small subtle">${sets.length} ${uiText("подх.", "sets")} · ${formatNumber(sumVolume(sets))} ${uiText("кг", "kg")}</span>
                  </summary>
                  ${[...groupBy([...sets].sort(compareRecordedSets), set => set.session_id).values()]
                    .flatMap(rows => numberedExerciseSets(rows)).map(({set, sequence}) => setRowMarkup(set, false, false, sequence)).join("")}
                </details>
              `
            )
            .join("") || uiText("<div class=\"empty-state\">Подходов пока нет.</div>", "<div class=\"empty-state\">No sets yet.</div>")
        }
      </section>
    </section>
  `;
}

function seriesText(sets) {
  return orderExerciseSets(sets).map(set => {
    const load=loadPresentation(set);
    const weight=load.detail ? load.text : Number.isFinite(set.weight_effective_kg)?formatNumber(set.weight_effective_kg):"—";
    return weight+" × "+set.reps;
  }).join(" · ");
}

function workingSeriesMarkup(sets, warmups) {
  const work = workingSets(sets, warmups);
  const warmupCount = sets.length - work.length;
  return `<div class="work-series">
    <p><strong>${uiText("Рабочая серия", "Working sets")}</strong> <span class="small subtle">· ${uiText("кг × повторы", "kg × reps")}</span></p>
    <p class="work-series-values">${escapeHtml(seriesText(work))}</p>
    ${warmupCount ? `<p class="small subtle">${uiText("Разминка", "Warm-up")} · ${warmupCount} ${russianPlural(warmupCount, uiText("подход", "set"), uiText("подхода", "sets"), uiText("подходов", "sets"))}</p>` : ""}
  </div>`;
}

function loadPresentation(set) {
  const profile = exerciseMetricProfile(set.exercise_id);
  const own = set.weight_input_kg, total=set.weight_effective_kg;
  const plain = {text:Number.isFinite(total) ? formatNumber(total)+uiText(" кг", " kg") : "—", detail:""};
  if (!Number.isFinite(own) || !Number.isFinite(total) || effectiveWeight(own,profile.displayMultiplier)!==total) return plain;
  const single = profile.weightUnit === "dumbbell";
  if (!single && profile.displayMultiplier!==2) return plain;
  const basis = single ? uiText("на гантель", "per dumbbell") : uiText("на сторону", "per side");
  return {text:displayDecimalInput(own)+uiText(" кг ", " kg ")+basis,detail:formatNumber(effectiveWeight(own,2))+uiText(" кг суммарно", " kg total")};
}
function canCorrect(set) {
  return set && !set.pending_delete && state.currentWorkout?.session_id===set.session_id &&
    state.currentWorkout.active_exercise_id===set.exercise_id && /^set_[a-f0-9-]{36}$/.test(set.set_id) &&
    !state.syncQueue.some(op=>op.entity_id===set.set_id && (op.action==="delete" || op.phase==="blocked"));
}

function setRowMarkup(set, showExercise = false, copyable = false, sequence = null, linked = false, warmups) {
  const load=loadPresentation(set);
  const recordedTime = historicalTimingText(fitnessJournal.historicalSeconds("s",set.set_id));
  const exercise = exerciseById(set.exercise_id);
  const kind = (warmups ?? classifyWarmups(state.sets, state.sessions)).get(set);
  const legacy = isLegacyFitnessPoint(sessionById(set.session_id));
  const warmupLabel = kind === "pattern" ? uiText("Разминка", "Warm-up") : kind === "estimated" ? uiText("Вероятно, разминка", "Likely warm-up") : "";
  return `
    <div class="set-row"${linked ? ' data-linked-report-set tabindex="-1"' : ''}>
      <span class="set-number">${escapeHtml(sequence ?? set.set_number ?? "—")}</span>
      ${copyable ? `<button class="set-main set-copy" type="button" aria-label="${uiText("Подставить сегодняшний подход", "Use today's set")} ${escapeHtml(set.set_number)} ${uiText("в форму", "in the form")}" data-copy-set-number="${escapeHtml(set.set_number)}" data-copy-weight="${escapeHtml(set.weight_input_kg ?? set.weight_effective_kg)}" data-copy-reps="${escapeHtml(set.reps)}" data-copy-comment="${escapeHtml(set.comment || "")}">` : '<div class="set-main">'}
        <strong>${showExercise ? `${escapeHtml(uiExercise(exercise) || set.exercise_id)} · ` : ""}${legacy ? `${uiText("Повторы", "Reps")}: ${escapeHtml(set.reps)}` : `${load.text} × ${escapeHtml(set.reps)}`}</strong>
        ${!legacy && load.detail?`<span class="load-total">${load.detail}</span>`:""}
        <span>${escapeHtml(set.local_time)}${set.comment ? ` · ${escapeHtml(displaySetComment(set.comment))}` : ""}</span>
        ${recordedTime ? `<span class="set-source-number" data-historical-timing>${uiText("Время в записи", "Recorded time")}: ${recordedTime}</span>` : ""}
        ${sequence !== null ? `<span class="set-source-number">${uiText("Исходный №", "Original no.")} ${escapeHtml(set.set_number ?? "—")}</span>` : ""}
        ${warmupLabel ? `<span class="set-warmup-label">${warmupLabel}</span>` : ""}
        ${copyable ? uiText("<span class=\"set-copy-hint\">Подставить в форму ↗</span>", "<span class=\"set-copy-hint\">Use this set ↗</span>") : ""}
      ${copyable ? '</button>' : '</div>'}
      <div class="set-row-actions">
        <span class="set-volume">${legacy ? "—" : `${formatNumber(set.volume_kg)} ${uiText("кг", "kg")}`}</span>
        ${copyable && canCorrect(set) ? `<button type="button" class="correct-set" data-correct-set="${set.set_id}" aria-label="${uiText("Исправить подход", "Edit set")} ${set.set_number}">${uiIcon("pencil")}${uiText("Исправить", "Edit")}</button>` : ""}
        <button class="set-delete" type="button" data-delete-set="${escapeHtml(set.set_id)}" aria-label="${set.pending_delete ? uiText("Проверяем результат удаления", "Checking deletion") : uiText("Удалить подход", "Delete set")}" ${set.pending_delete ? "disabled" : ""}>${copyable && !set.pending_delete ? uiIcon("trash") : ""}${set.pending_delete ? uiText("Проверяем…", "Checking…") : uiText("Удалить", "Delete")}</button>
      </div>
    </div>
  `;
}

function workoutView() {
  return state.currentWorkout ? activeWorkoutView() : startWorkoutView();
}

function exercisePickerSearchMarkup() {
  return uiText("<input class=\"search\" type=\"search\" data-picker-search aria-label=\"Поиск по всему каталогу упражнений\" placeholder=\"Поиск по всему каталогу\" autocomplete=\"off\">", "<input class=\"search\" type=\"search\" data-picker-search aria-label=\"Search all exercises\" placeholder=\"Search library\" autocomplete=\"off\">");
}

function exercisePickerAttributes(exercise, personal) {
  return `data-picker-item="${escapeHtml(exercise.exercise_id)}" ${personal.has(exercise.exercise_id) ? 'data-picker-personal' : 'hidden'}`;
}

function groupedExercisePickerMarkup() {
  const personal = personalExerciseIds();
  return [...groupBy(directoryIndex().entries, entry => entry.group)]
    .map(
      ([groupName, entries]) => `
        <fieldset class="exercise-group" data-picker-group ${entries.some(({ exercise }) => personal.has(exercise.exercise_id)) ? "" : "hidden"}>
          <legend>${escapeHtml(uiLabel(groupName))}</legend>
          <div class="exercise-picker">
            ${entries
              .map(
                ({ exercise }) => `
                  <label class="check-card" ${exercisePickerAttributes(exercise, personal)}>
                    <input
                      type="checkbox"
                      name="exercise"
                      value="${escapeHtml(exercise.exercise_id)}"
                    />
                    <span>
                      <strong>${escapeHtml(uiExercise(exercise))}</strong>
                      <span lang="en" ${inEnglish() ? "hidden" : ""}>${escapeHtml(exercise.exercise_name_en)}</span>
                    </span>
                  </label>
                `
              )
              .join("")}
          </div>
        </fieldset>
      `
    )
    .join("");
}

function trainingPlanCard(template) {
  const exercises = statisticsExerciseIds(template.exercise_ids).map(exerciseById);
  const ready = exercises.every(Boolean);
  const count = exercises.length;
  return `
    <details class="template-card" data-training-plan="${escapeHtml(template.id)}" ${openTrainingPlans.has(template.id) ? "open" : ""}>
      <summary>
        <span><strong>${escapeHtml(uiTitle(template))}</strong><small>${count} ${russianPlural(count, uiText("упражнение", "exercise"), uiText("упражнения", "exercises"), uiText("упражнений", "exercises"))}</small></span>
        <span class="template-chevron" aria-hidden="true"></span>
      </summary>
      <div class="template-content">
        ${ready ? `<ol>${exercises.map((exercise) => `<li><span>${escapeHtml(uiExercise(exercise))}</span><small>${escapeHtml(uiLabel(exerciseCatalogGroup(exercise.exercise_id)))}</small></li>`).join("")}</ol>` : `<p class="inline-note">${uiText("Синхронизируй каталог, чтобы открыть полный состав.", "Sync to load the full library.")}</p>`}
        <button class="button full" type="button" data-start-template="${escapeHtml(template.id)}" ${ready && state.capability?.uuid_creation ? "" : "disabled"}>${uiText("Начать тренировку", "Start workout")}</button>
        ${template.personal ? `<button class="button secondary full" type="button" data-edit-training-plan="${escapeHtml(template.id)}">${uiText("Изменить план", "Edit plan")}</button>` : ""}
      </div>
    </details>
  `;
}

function startWorkoutView() {
  const previous = state.sessions.find(s => s.session_id === repeatSourceId) || state.sessions.find(s => setsForSession(s.session_id).length);
  const repeat = previous ? repeatPlan(previous.session_id, state.sets, state.exercises) : null;
  const recent = recentWorkoutToResume(state.sessions, resumeWorkoutOptions());
  const personal = personalTrainingPlans(state.settings);
  return `
    <section class="screen workout-screen">
      <header class="section-cover section-masthead cover-workout">
        <p class="eyebrow">${uiText("Новая тренировка", "New workout")}</p>
        <h1 class="screen-title">${uiText("Что делаем сегодня?", "What are we training?")}</h1>
        <p class="screen-lead">${uiText("Воскресенье — основная тренировка. Для второго занятия выбери вторник или четверг. Любой план можно начать в любой день.", "Sunday is your main workout. Choose Tuesday or Thursday for a second session. Any plan works on any day.")}</p>
      </header>

      ${recent && resumableWorkoutFor(recent) ? `<section class="card section resume-workout-card"><h2>${uiText("Только что завершили?", "Just finished?")}</h2><p>${uiText("Можно продолжить тренировку с", "Resume your workout from")} ${escapeHtml(recent.local_start_time.slice(0, 5))}. ${uiText("Все подходы останутся на месте.", "Your sets will be kept.")}</p><button class="button" type="button" data-resume-session="${escapeHtml(recent.session_id)}">${uiText("Продолжить эту тренировку", "Resume this workout")}</button></section>` : ""}

      ${repeat?.exerciseIds.length ? `<section class="card section repeat-card"><h2>${uiText("Повторить тренировку", "Repeat workout")}</h2><p>${formatDate(previous.local_date)} · ${repeat.exerciseIds.length} ${uiText("упражнений. Можно изменить состав перед началом. Подсказки веса и повторов — из первого подхода каждого упражнения.", "exercises. You can edit the plan first. Suggested weights and reps come from the first set of each exercise.")}</p><details><summary>${uiText("Подготовить тренировку", "Prepare workout")}</summary><form id="repeat-workout-form" data-source="${previous.session_id}">${repeat.exerciseIds.map(id => `<label class="repeat-option"><input type="checkbox" name="exercise" value="${id}" checked><span>${escapeHtml(uiExercise(exerciseById(id)))}<small>${formatNumber(repeat.inputs[id].weight)} ${uiText("кг (ввод) ×", "kg entered ×")} ${repeat.inputs[id].reps}</small></span></label>`).join("")}<button class="button" type="submit">${uiText("Начать с этим составом", "Start with these exercises")}</button><p class="inline-note">${uiText("Начнётся новая тренировка без выполненных подходов. Веса, повторы и состав можно менять во время занятия.", "This starts a new workout with no completed sets. You can change exercises, weights and reps as you go.")}</p></form></details></section>` : ""}
      <section class="section template-grid" aria-label="${uiText("Готовые планы", "Built-in plans")}">
        ${TRAINING_TEMPLATES.map(trainingPlanCard).join("")}
      </section>
      <section class="section">
        <div class="section-heading"><h2>${uiText("Мои планы", "My plans")}</h2><button class="button secondary" type="button" data-edit-training-plan>${uiText("Создать план", "Create plan")}</button></div>
        ${personal.length ? `<div class="template-grid">${personal.map(trainingPlanCard).join("")}</div>` : ""}
      </section>

      <section class="section">
        <details class="free-workout">
          <summary>
            <span>
              <strong>${uiText("Свободная тренировка", "Free workout")}</strong>
              <small>${uiText("Выбрать любые упражнения по группам мышц", "Choose exercises by muscle group")}</small>
            </span>
            <span class="status-badge">${directoryIndex().entries.length}</span>
          </summary>
          <form id="start-workout-form">
            ${exercisePickerSearchMarkup()}
            <div class="grouped-picker">
              ${groupedExercisePickerMarkup()}
            </div>
            <button class="button full" type="submit" ${state.exercises.length && state.capability?.uuid_creation ? "" : "disabled"}>${uiText("Начать свободную тренировку", "Start free workout")}</button>
          </form>
        </details>
      </section>
    </section>
  `;
}

function workoutHistoryMarkup(exercise, workout) {
  const history = workout.exercise_history?.[exercise.exercise_id];
  if (!history?.visible) {
    return `
      <section class="section workout-panel inline-history">
        <div class="exercise-heading">
          <div>
            <span class="small subtle">${uiText("История этого упражнения", "Exercise history")}</span>
            <h3>${uiText("Что было в прошлый раз?", "How did it go last time?")}</h3>
          </div>
        </div>
        <button class="button secondary full" type="button" data-history-show="${escapeHtml(exercise.exercise_id)}">
          ${uiText("Показать прошлую тренировку", "Show last workout")}
        </button>
      </section>
    `;
  }

  const items = history.items || [];
  return `
    <section class="section workout-panel inline-history">
      <div class="section-heading">
        <div>
          <span class="small subtle">${uiText("История этого упражнения", "Exercise history")}</span>
          <h3>${uiText("Прошлые тренировки", "Previous workouts")}</h3>
        </div>
        <button class="text-button" type="button" data-history-hide="${escapeHtml(exercise.exercise_id)}">${uiText("Скрыть историю", "Hide history")}</button>
      </div>
      ${
        history.loading
          ? uiText("<div class=\"empty-state compact\">Загружаем последнюю тренировку…</div>", "<div class=\"empty-state compact\">Loading last workout…</div>")
          : items.length
            ? items.map(historySessionMarkup).join("")
            : `<div class="empty-state compact">${
                history.error === "unavailable"
                  ? uiText("История временно недоступна без синхронизации.", "History is unavailable until you sync.")
                  : uiText("Истории по этому упражнению пока нет.", "No history for this exercise.")
              }</div>`
      }
      ${
        history.source === "local" && items.length
          ? uiText("<p class=\"inline-note\">История сохранена на этом устройстве.</p>", "<p class=\"inline-note\">History is available on this device.</p>")
          : ""
      }
      ${
        history.next_cursor && !history.loading
          ? `<button class="button ghost full" type="button" data-history-more="${escapeHtml(exercise.exercise_id)}">${uiText("Показать ещё", "Show more")}</button>`
          : ""
      }
    </section>
  `;
}

function historySessionMarkup(item) {
  const bestSet = item.best_set;
  return `
    <article class="history-session">
      <div class="row-between">
        <strong>${formatDate(item.date)}</strong>
        <span class="status-badge">${formatNumber(item.total_volume)} ${uiText("кг", "kg")}</span>
      </div>
      <div class="history-set-list">
        ${item.sets
          .map(
            (set) => `
              <button
                class="history-set-copy"
                type="button"
                aria-label="${uiText("Подставить подход", "Use set")} ${escapeHtml(set.set_number)} ${uiText("в форму", "in the form")}"
                data-copy-set-number="${escapeHtml(set.set_number)}"
                data-copy-weight="${escapeHtml(set.weight_input_kg ?? set.weight_kg)}"
                data-copy-reps="${escapeHtml(set.reps)}"
                data-copy-comment="${escapeHtml(set.comment || "")}"
              >
                <b>${escapeHtml(set.sequence ?? set.set_number ?? "—")}</b>
                ${set.sequence != null ? `<small class="set-source-number">${uiText("Исходный №", "Original no.")} ${escapeHtml(set.set_number ?? "—")}</small>` : ""}
                ${formatNumber(set.weight_kg)} ${uiText("кг ×", "kg ×")} ${escapeHtml(set.reps)}
                ${set.comment ? `<small>${escapeHtml(displaySetComment(set.comment))}</small>` : ""}
              </button>
            `
          )
          .join("")}
      </div>
      ${
        bestSet
          ? `<p class="inline-note">${uiText("Лучший подход", "Best set")}: ${formatNumber(bestSet.weight_kg)} ${uiText("кг ×", "kg ×")} ${escapeHtml(bestSet.reps)}</p>`
          : ""
      }
    </article>
  `;
}

function leverWeightLabel(totalLoad) {
  return totalLoad ? uiText("Общий вес, кг", "Total weight, kg") : uiText("Вес на один рычаг, кг", "Weight per arm, kg");
}

function activeWorkoutView() {
  const workout = state.currentWorkout;
  const session = sessionById(workout.session_id);
  const workoutSets = setsForSession(workout.session_id);
  const selectedExercises = workout.selected_exercise_ids
    .map(exerciseById)
    .filter(Boolean);
  const activeExercise =
    exerciseById(workout.active_exercise_id) || selectedExercises[0] || state.exercises[0];
  const exerciseSets = workoutSets.filter(
    (set) => set.exercise_id === activeExercise?.exercise_id
  );
  const comparableId=statisticsExerciseId(activeExercise.exercise_id);
  const comparableSets=recordedGroups().get(comparableId) || [];
  const warmups = classifyWarmups(comparableSets, state.sessions);
  const previousSets = latestPreviousExerciseSets(comparableSets, workout.session_id);
  const previous = previousSets[0];
  const suggestedSet = exerciseSets.at(-1) || previous;
  const lastInputs = workout.last_inputs?.[activeExercise?.exercise_id] || {};
  const draftKey = `${workout.session_id}/${activeExercise.exercise_id}`;
  const draft = workoutDrafts.get(draftKey);
  const allowTotalLoad = EXERCISES_WITH_LOAD_MODES.has(activeExercise.exercise_id);
  const totalLoad = allowTotalLoad && (draft?.weightBasis ?? lastInputs.weightBasis) === "total";
  const previousInput = previous ? exerciseInputWeightFor(previous, activeExercise.exercise_id) : undefined;
  const suggestedInput = suggestedSet === previous ? previousInput : suggestedSet?.weight_input_kg;
  const storedWeight = lastInputs.weight ?? suggestedInput ?? 0;
  const suggestedWeight = draft?.weight ?? (totalLoad ? storedWeight * 2 : storedWeight);
  const suggestedReps = draft?.reps ?? lastInputs.reps ?? suggestedSet?.reps ?? 10;
  const suggestedNote = suggestedExerciseNote(draft, lastInputs, exerciseSets.at(-1), previous);
  const selectedDirectoryIds = new Set(workout.selected_exercise_ids.map(exerciseDirectoryId));
  const availableExercises = directoryIndex().entries.filter(({ exercise }) => !selectedDirectoryIds.has(exercise.exercise_id));
  const activeConfig = exerciseConfig(activeExercise?.exercise_id);
  const activeMetricProfile = exerciseMetricProfile(activeExercise?.exercise_id);

  const number = Math.max(0, ...exerciseSets.map((set) => Number(set.set_number) || 0)) + 1;
  const mixedPrevious = previousSets.some(set => set.exercise_id !== previous.exercise_id);
  const comparable = (mixedPrevious
    ? previousSets[number - 1]
    : previousSets.find(set => Number(set.set_number) === number)) || previous;
  const setupNote = state.settings[exerciseSetupKey(activeExercise.exercise_id)];
  const weightLabel = allowTotalLoad ? leverWeightLabel(totalLoad) : uiLabel(activeConfig.weight_input_label) || (activeMetricProfile.weightUnit === "dumbbell" ? uiText("Вес гантели, кг", "Per dumbbell, kg") : activeMetricProfile.displayMultiplier === 2 ? uiText("Вес на сторону, кг", "Per side, kg") : uiText("Вес, кг", "Weight, kg"));
  const currentIndex = selectedExercises.findIndex(item => item.exercise_id === activeExercise.exercise_id);
  const nextExercise = selectedExercises[currentIndex + 1];
  const saved = lastSavedSet && exerciseSets.some(s=>s.set_id===lastSavedSet.setId) && lastSavedSet.exerciseId === activeExercise.exercise_id && lastSavedSet.sessionId === workout.session_id && Date.now() - lastSavedSet.at < 6000;
  return `<section class="screen workout-screen active-workout-screen">
    <div class="workout-topline section-cover cover-workout"><h1 class="screen-title">${escapeHtml(workoutTitle(workout) || uiText("Тренировка", "Workout"))}</h1></div>
    <div class="workout-layout">
      <div class="workout-main-column">
      <div class="workout-entry-column">
      <section class="section workout-panel workout-exercise-select">
        <div class="section-heading"><span class="eyebrow">${escapeHtml(uiLabel(exerciseCatalogGroup(activeExercise.exercise_id)))} · ${currentIndex + 1} ${uiText("из", "of")} ${selectedExercises.length}</span><div class="exercise-header-actions"><select class="gym-control" id="active-exercise" aria-label="${uiText("Сменить упражнение", "Switch exercise")}"><option value="" disabled selected>${uiText("Сменить", "Switch")}</option>
          ${nextExercise ? `<option value="${escapeHtml(nextExercise.exercise_id)}">${uiText("Далее", "Next")} · ${escapeHtml(uiExercise(nextExercise))}</option>` : ""}
          ${selectedExercises.filter(item=>item!==nextExercise).map(exercise => `<option value="${escapeHtml(exercise.exercise_id)}">${escapeHtml(uiExercise(exercise))}</option>`).join("")}</select><button id="open-exercise-actions" class="button secondary workout-icon-button" type="button" aria-label="${uiText("Действия упражнения", "Exercise actions")}" aria-haspopup="dialog">⋯</button></div></div>
        <div class="active-exercise-intro">
          ${exerciseMediaMarkup(activeExercise, true)}
          <div>
            <h2 tabindex="-1">${escapeHtml(uiExercise(activeExercise))}</h2>
            <p class="small subtle exercise-english" lang="en" ${inEnglish() ? "hidden" : ""}>${escapeHtml(activeExercise.exercise_name_en)}</p>
          </div>
        </div>
        ${setupNote ? `<p class="exercise-setup-note"><strong>${uiText("Настройка", "Setup")}</strong> ${escapeHtml(setupNote)}</p>` : ""}
        ${previousSetReferenceMarkup(comparable, activeExercise.exercise_id, weightLabel, totalLoad, warmups)}
        ${previousSets.length > 1 ? `<details class="previous-working-series">
          <summary>${uiText("Прошлая рабочая серия", "Last working sets")}</summary>
          <p>${seriesText(workingSets(previousSets, warmups))} <span class="small subtle">${uiText("кг × повторы", "kg × reps")}</span></p>
        </details>` : ""}
      </section>
      ${recentSetMarkup(exerciseSets)}
      <form class="section workout-panel set-entry" id="add-set-form" data-draft-key="${escapeHtml(draftKey)}">
        <div class="section-heading"><h2>${uiText("Подход", "Set")} ${number}</h2><span class="small subtle">${exerciseSets.length ? `${exerciseSets.length} ${uiText("уже записано", "logged")}` : uiText("Начнём с первого", "Start with the first")}</span></div>
        ${allowTotalLoad ? `<label class="analytics-select weight-basis-control">${uiText("Как записать вес", "How to log weight")}
          <select class="gym-control" id="set-weight-basis" name="weight-basis" data-weight-basis="${totalLoad ? "total" : "side"}">
            <option value="side"${totalLoad ? "" : " selected"}>${uiText("На один рычаг", "Per lever")}</option>
            <option value="total"${totalLoad ? " selected" : ""}>${uiText("Суммарно на два рычага", "Total for both levers")}</option>
          </select>
        </label>` : ""}
        <div class="form-grid set-inputs">
          <div class="field"><label for="weight-input">${weightLabel}</label><div class="stepper"><button class="icon-button" type="button" data-adjust-input="weight-input" data-delta="-2.5" aria-label="${uiText("Уменьшить вес на 2,5 кг", "Decrease weight by 2.5 kg")}">−</button><input class="gym-control" id="weight-input" name="weight" type="text" inputmode="decimal" autocomplete="off" pattern="[0-9]+([.,][0-9]+)?" value="${escapeHtml(displayDecimalInput(suggestedWeight))}" required /><button class="icon-button" type="button" data-adjust-input="weight-input" data-delta="2.5" aria-label="${uiText("Увеличить вес на 2,5 кг", "Increase weight by 2.5 kg")}">+</button></div></div>
          <div class="field"><label for="reps-input">${uiText("Повторы", "Reps")}</label><div class="stepper"><button class="icon-button" type="button" data-adjust-input="reps-input" data-delta="-1" aria-label="${uiText("Уменьшить повторы", "Fewer reps")}">−</button><input class="gym-control" id="reps-input" name="reps" type="number" min="1" max="999" step="1" inputmode="numeric" value="${escapeHtml(suggestedReps)}" required /><button class="icon-button" type="button" data-adjust-input="reps-input" data-delta="1" aria-label="${uiText("Увеличить повторы", "More reps")}">+</button></div></div>
        </div>
        ${activeMetricProfile.displayMultiplier !== 1 ? `<p class="inline-note" id="effective-weight-note">${uiText("Суммарный вес", "Total weight")}: ${formatNumber(effectiveWeight(parseDecimalInput(suggestedWeight) || 0, totalLoad ? 1 : activeMetricProfile.displayMultiplier))} ${uiText("кг.", "kg.")}</p>` : ""}
        ${EXERCISE_LIBRARY.has(activeExercise.exercise_id) && ["dumbbell", "kettlebell"].includes(activeExercise.equipment_type) ? uiText("<p class=\"inline-note\">Для двух снарядов укажи их суммарный вес, для одного — его вес.</p>", "<p class=\"inline-note\">For two weights, enter their combined weight. For one, enter its weight.</p>") : ""}
        <details class="optional-fields" ${(draft?.extraOpen ?? Boolean(suggestedNote)) || activeExercise.exercise_id === "ex_other_unclassified" ? "open" : ""}><summary>${uiText("Комментарий и тяжесть подхода", "Notes and effort")}<span data-note-filled ${suggestedNote || draft?.rpe ? "" : "hidden"}>${uiText(" · заполнено", " · added")}</span></summary><div class="form-grid"><div class="field full"><label for="notes-input">${uiText("Комментарий к подходу", "Set notes")}</label><textarea id="notes-input" name="notes" placeholder="${activeExercise.exercise_id === "ex_other_unclassified" ? uiText("Название упражнения и особенности выполнения", "Exercise name and instructions") : uiText("Например: высота сиденья 6", "E.g. seat height 6")}">${escapeHtml(suggestedNote)}</textarea>
          <button type="button" class="text-button" id="undo-previous-note" hidden>${uiText("Вернуть прежний текст", "Restore previous notes")}</button>
          <span class="inline-note">${uiText("Сохраняется для следующих подходов этого упражнения. Можно изменить или очистить.", "Kept for later sets of this exercise. Edit or clear at any time.")}</span></div><div class="field full"><label for="rpe-input">${uiText("Тяжесть от 1 до 10 · RPE", "Effort from 1 to 10 · RPE")}</label><input id="rpe-input" name="rpe" type="text" inputmode="decimal" pattern="[0-9]+([.,][0-9]+)?" placeholder="${uiText("Необязательно", "Optional")}" value="${escapeHtml(displayDecimalInput(draft?.rpe))}" /></div></div></details>
        <p class="form-error" id="set-form-error" role="alert" hidden></p>
      </form>
      ${saveDockMarkup(saved,number)}
      </div>
      <div class="workout-results-column">
      <section class="section workout-today">
        <div class="section-heading">
          <h2>${uiText("Записано сегодня", "Logged today")}</h2>
          <span class="today-volume">${formatNumber(sumVolume(exerciseSets))} ${uiText("кг всего", "kg total")}</span>
        </div>
        ${exerciseSets.length >= 3 ? workingSeriesMarkup(exerciseSets, warmups) : ""}
        <div class="card-list">
          ${
            [...exerciseSets].sort((a, b) => compareSetsByExerciseOrder(b, a)).map((set) => `<div class="history-day">${setRowMarkup(set, false, true, null, false, warmups)}</div>`).join("") ||
            uiText("<div class=\"empty-state\">Первый подход ещё не записан.</div>", "<div class=\"empty-state\">No sets logged yet.</div>")
          }
        </div>
      </section>

      <section class="section card workout-total">
        <div class="section-heading">
          <h2>${uiText("Итого за тренировку", "Workout totals")}</h2>
          <span class="status-badge">${workoutSets.length} ${uiText("подх.", "sets")}</span>
        </div>
        <p>${formatNumber(sumVolume(workoutSets))} ${uiText("кг общего объёма", "kg total volume")}</p>
      </section>
      </div>
      </div>
      <aside class="workout-context-column" aria-label="${uiText("Предыдущие подходы", "Previous sets")}">
      ${workoutHistoryMarkup(activeExercise, workout)}
      </aside>
      <aside class="workout-plan-column" aria-label="${uiText("План и выбор упражнений", "Plan and exercises")}">
      ${activeWorkoutPlanMarkup(workout.session_id, selectedExercises, activeExercise.exercise_id, workoutSets)}

      <section class="section workout-add">
        <details class="add-exercise-panel">
          <summary>
            <span><strong>${uiText("Добавить упражнение", "Add exercise")}</strong><small>${uiText("Доступно в любой момент тренировки", "Available throughout the workout")}</small></span>
            <span class="status-badge">${availableExercises.length}</span>
          </summary>
          ${availableExercises.length ? `<div class="add-catalog-controls">
            <input class="search" type="search" data-add-search aria-label="${uiText("Найти упражнение для тренировки", "Find an exercise")}" placeholder="${uiText("Название на русском или английском", "Search in English or Russian")}" autocomplete="off">
            <label class="analytics-select">${uiText("Мышцы", "Muscles")}
              <select class="gym-control" data-add-group><option value="">${uiText("Все группы", "All groups")}</option>${catalogOptions([...new Set(availableExercises.map(entry => entry.group))])}</select>
            </label>
            <p class="small subtle" data-add-count role="status"></p>
          </div>
          <div data-add-results></div>
          <button class="button secondary" type="button" data-add-more hidden>${uiText("Показать ещё", "Show more")}</button>`
            : uiText("<div class=\"empty-state compact\">Все упражнения уже добавлены.</div>", "<div class=\"empty-state compact\">All exercises already added.</div>")}
        </details>
      </section>

      </aside>
    </div>
    ${workoutSectionsMarkup()}
    </section>`;
}

function activeWorkoutPlanMarkup(sessionId, exercises, activeId, sets) {
  const counts = new Map();
  for (const set of sets) {
    if (set.pending_delete) continue;
    const id = statisticsExerciseId(set.exercise_id);
    counts.set(id, (counts.get(id) || 0) + 1);
  }
  const logged = exercises.filter(exercise => counts.has(statisticsExerciseId(exercise.exercise_id))).length;
  const editing = planEditSessionId === sessionId;
  const isOpen = activePlanDisclosure?.open ?? matchMedia("(min-width: 1240px)").matches;
  const activeIndex = exercises.findIndex(exercise => exercise.exercise_id === activeId);
  const preview = activeIndex < 0 ? [] : exercises.slice(activeIndex, activeIndex + 2);
  return `<details class="section plan-manager" data-plan-session="${escapeHtml(sessionId)}" ${isOpen ? "open" : ""} ${editing ? "data-editing" : ""}>
    <summary class="plan-summary">
      <span class="plan-summary-icon" aria-hidden="true">${uiIcon("workout")}</span>
      <span class="plan-summary-info"><strong>${uiText("План тренировки", "Workout plan")}</strong><small>${logged} ${uiText("из", "of")} ${exercises.length} ${uiText("с подходами", "with sets")}</small></span>
      <span class="plan-summary-chevron" aria-hidden="true"></span>
      ${preview.length ? `<span class="plan-preview">${preview.map((exercise, index) => `
        <span class="plan-preview-row">
          <span>${index === 0 ? uiText("Сейчас", "Now") : uiText("Далее", "Next")}</span>
          <strong>${escapeHtml(uiExercise(exercise))}</strong>
        </span>`).join("")}</span>` : ""}
    </summary>
    <div class="plan-toolbar">
      <button class="button secondary" id="edit-active-plan" type="button" aria-pressed="${editing}">${editing ? uiText("Готово", "Done") : uiText("Редактировать", "Edit")}</button>
    </div>
    <ol class="plan-list" aria-label="${uiText("Упражнения по порядку", "Exercise order")}">
      ${exercises.map((exercise,index) => {
        const id = escapeHtml(exercise.exercise_id);
        const name = escapeHtml(uiExercise(exercise));
        const current = exercise.exercise_id === activeId;
        const count = counts.get(statisticsExerciseId(exercise.exercise_id)) || 0;
        return `<li class="plan-item" ${current ? "data-current" : ""}>
          <button class="plan-exercise" type="button" data-select-exercise="${id}" aria-pressed="${current}">
            <span class="plan-index" aria-hidden="true">${index + 1}</span>
            ${exerciseMediaMarkup(exercise)}
            <span class="plan-exercise-copy">
              <strong>${name}</strong>
              <small>${current ? uiText("<b class=\"plan-current-label\">Сейчас</b>", "<b class=\"plan-current-label\">Now</b>") : ""}
                <span>${escapeHtml(uiLabel(exerciseCatalogGroup(exercise.exercise_id)))}</span>
                ${count ? `<span class="plan-set-count">${count} ${russianPlural(count,uiText("подход", "set"),uiText("подхода", "sets"),uiText("подходов", "sets"))}</span>` : ""}
              </small>
            </span>
          </button>
          <div class="plan-actions" aria-label="${uiText("Редактирование", "Editing")}: ${name}">
            <button type="button" data-move-exercise="${id}" data-direction="-1" ${index === 0 ? "disabled" : ""} aria-label="${uiText("Поднять упражнение", "Move exercise up")}">↑</button>
            <button type="button" data-move-exercise="${id}" data-direction="1" ${index === exercises.length - 1 ? "disabled" : ""} aria-label="${uiText("Опустить упражнение", "Move exercise down")}">↓</button>
            <button type="button" data-remove-exercise="${id}" ${exercises.length === 1 ? "disabled" : ""} aria-label="${uiText("Убрать упражнение", "Remove exercise")}">×</button>
          </div>
        </li>`;
      }).join("")}
    </ol>
  </details>`;
}

function saveDockMarkup(saved, number) {
  return `<div class="set-save-dock ${saved ? "saved" : ""}"><div class="save-feedback" role="status">${saved ? `${uiIcon("check")} ${uiText("Подход", "Set")} ${lastSavedSet.number} ${uiText("записан", "saved")}` : `<span>${uiText("Подход", "Set")} ${number}</span><small>${uiText("Запись на устройстве", "Saved on device")}</small>`}</div><button class="button" id="save-set" type="submit" form="add-set-form" ${isSavingSet ? "disabled" : ""}>${isSavingSet ? uiText("Сохраняем…", "Saving…") : uiText("Сохранить подход", "Save set")}${uiIcon("check")}</button>
    <button class="button secondary workout-icon-button" id="open-workout-sections" type="button" aria-label="${uiText("Разделы и завершение тренировки", "Sections and finish workout")}" aria-haspopup="dialog" aria-controls="workout-sections">${uiIcon("exercises")}</button></div>`;
}

function workoutSectionsMarkup() {
  return `<dialog class="card workout-sheet" id="workout-sections" aria-labelledby="workout-sections-title">
    <div class="section-heading"><h2 id="workout-sections-title">${uiText("Разделы", "Sections")}</h2>
      <button class="button secondary workout-icon-button" type="button" data-close-workout-dialog aria-label="${uiText("Закрыть", "Close")}" autofocus>${uiIcon("close")}</button></div>
    ${navMarkup("workout", "workout-section-links")}
    <div class="workout-sheet-status">${connectionMarkup()}</div>
    <button class="button secondary workout-finish-action" type="button" data-finish-workout>${uiText("Завершить тренировку", "Finish workout")}</button>
  </dialog>`;
}

function previousSetReferenceMarkup(set, exerciseId, weightLabel, totalLoad, warmups) {
  if (!set) return uiText("<p class=\"previous-hint\">Первый подход этого упражнения в дневнике</p>", "<p class=\"previous-hint\">First recorded set of this exercise</p>");
  const input = exerciseInputWeightFor(set, exerciseId);
  const total = set.weight_effective_kg;
  const reps = set.reps;
  const note = exerciseNoteFromComment(set.comment);
  const copyLabel = note
    ? uiText("Подставить вес, повторы и комментарий из подхода", "Use weight, reps and notes from set")
    : uiText("Подставить вес и повторы из прошлого подхода", "Use previous weight and reps");
  const kind = warmups.get(set);
  const category = kind === "pattern" ? uiText(" · разминка", " · warm-up") : kind === "estimated" ? uiText(" · вероятно разминка", " · likely warm-up") : "";
  return `<div class="previous-hint">
    <button class="previous-set-copy" type="button" data-copy-weight="${escapeHtml(input)}" data-copy-reps="${escapeHtml(reps)}" data-copy-note="${escapeHtml(note)}" aria-label="${copyLabel} ${escapeHtml(set.set_number)}">
      <span>${uiText("В прошлый раз · №", "Last time · no.")}${escapeHtml(set.set_number)}${category}</span>
      <strong data-previous-weight-side="${escapeHtml(formatNumber(input))}" data-previous-weight-total="${escapeHtml(formatNumber(total))}" data-previous-reps="${escapeHtml(reps)}">${formatNumber(totalLoad ? total : input)} ${uiText("кг ×", "kg ×")} ${escapeHtml(reps)}</strong>
      <span aria-hidden="true">↗</span>
    </button>
    <span class="previous-set-basis"><span data-previous-basis>${escapeHtml(weightLabel.replace(uiText(", кг", ", kg"), ""))}</span> · ${formatDate(set.local_date, true)}</span>
  </div>`;
}

function exerciseSetupKey(exerciseId) {
  return "exercise_setup_" + statisticsExerciseId(exerciseId);
}

function sessionHistoryCardMarkup(session) {
  const summary = sessionSummary(session.session_id);
  const extra = fitnessRows().filter(row=>row.sessionId===session.session_id);
  const counts = fitnessJournalCounts(extra,summary.setCount);
  const coverage = coverageForDisplay(fitnessPointCoverage(session),extra.length);
  return `
    <a class="card interactive" href="#/session/${encodeURIComponent(session.session_id)}">
      <div class="row-between">
        <div>
          <h3>${formatDate(session.local_date)}</h3>
          <p>${escapeHtml(session.local_start_time)} ${coverage ? "" : `· ${escapeHtml(session.source === "gym_pwa_local" ? uiText("Дневник", "Journal") : uiText("Импорт", "Imported"))}`}</p>
          ${coverage ? `<p>${escapeHtml(fitnessPointCoverageLabel(coverage,counts.cardio ? uiText("записей", "entries") : uiText("подходов", "sets")))}</p>` : ""}
        </div>
        <span class="status-badge">${summary.exerciseCount} ${uiText("упр.", "ex.")}</span>
      </div>
      <div class="card-stats session-card-stats">
        <div class="card-stat"><strong>${counts.strength}</strong><span>${counts.cardio ? uiText("силовые подходы", "strength sets") : russianPlural(counts.strength, uiText("подход", "set"), uiText("подхода", "sets"), uiText("подходов", "sets"))}</span></div>
        <div class="card-stat"><strong>${coverage?.legacy ? "—" : formatNumber(summary.volume)}</strong><span>${uiText("кг объём", "kg volume")}</span></div>
        <div class="card-stat"><strong>${timeSpentLabel(summary.duration.seconds, summary.duration.estimated)}</strong><span>${uiText("в зале", "in the gym")}</span></div>

      </div>
      ${counts.cardio ? `<p class="small subtle">${fitnessCountsLabel(counts)}</p>` : ""}
    </a>
  `;
}

function fitnessRows() { return fitnessJournal.rows || []; }
function journalRowTime(id) { return fitnessJournal.historicalSeconds("j",id); }
function reportState() { return {...state,fitnessJournalRows:fitnessRows()}; }
function fitnessCountsLabel(counts) {
  return `${uiText("Всего записей", "Total entries")}: ${formatNumber(counts.total)} · ${uiText("Силовые подходы", "Strength sets")}: ${formatNumber(counts.strength)} · ${uiText("Кардио", "Cardio")}: ${formatNumber(counts.cardio)}`;
}
function renderHistoricalDayCard(day,rows) {
  return `<article class="card fitness-journal-card" data-fitness-day="${day}"><p class="small subtle">${uiText("Неполная историческая запись", "Partial historical entry")}</p>
    <h3><a href="#/day/${day}">${formatDate(day)}</a></h3>
    <p>${fitnessCountsLabel(fitnessJournalCounts(rows))}</p><p class="small subtle">${uiText("Границы тренировки не установлены", "Workout boundaries are unknown")}</p></article>`;
}
function monthHistoryMarkup(summary) {
  const unlinked = dayOnlyGroups((summary.fitnessRows || []).filter(row=>!row.sessionId));
  const entries = [
    ...summary.sessions.map(session=>({day:session.local_date,markup:sessionHistoryCardMarkup(session)})),
    ...unlinked.map(group=>({day:group.day,markup:renderHistoricalDayCard(group.day,group.rows)})),
  ].sort((left,right)=>right.day.localeCompare(left.day));
  const counts = fitnessJournalCounts(summary.fitnessRows || [],summary.sets);
  const estimated = summary.estimatedDurationWorkouts > 0;
  const incompleteDuration = summary.durationWorkouts < summary.workouts;
  return `
    <article class="month-group">
      <div class="card-list history-grid">
        ${entries.map(entry=>entry.markup).join("")}
      </div>
      <details class="month-stats-details" ${journalUi.openSummaries.has(summary.month) ? "open" : ""}><summary>${uiText("Итоги месяца", "Monthly summary")}</summary>
      <div class="card month-summary">
        <div class="section-heading month-heading">
          <div>
            <p class="eyebrow">${uiText("Месяц", "Month")}</p>
            <h2>${escapeHtml(formatMonth(summary.month))}</h2>
          </div>
          <span class="status-badge">${summary.workouts} ${workoutNoun(summary.workouts)}</span>
        </div>
        <div class="month-kpis">
          <div><strong>${summary.workouts}</strong><span>${workoutNoun(summary.workouts)}</span></div>
          <div><strong>${counts.strength}</strong><span>${summary.fitnessRows?.length ? uiText("силовые подходы", "strength sets") : russianPlural(counts.strength, uiText("подход", "set"), uiText("подхода", "sets"), uiText("подходов", "sets"))}</span></div>
          <div><strong>${summary.sessions.every(isLegacyFitnessPoint) ? "—" : `${formatNumber(summary.volume)} ${uiText("кг", "kg")}`}</strong><span>${uiText("общий объём", "total volume")}</span></div>
          <div><strong>${summary.durationWorkouts ? timeSpentLabel(summary.durationSeconds, estimated) : "—"}</strong><span>${uiText("время в зале", "time in gym")}</span></div>
        </div>
        ${summary.fitnessRows?.length ? `<p class="small subtle" data-month-activity-totals>${fitnessCountsLabel(counts)}.</p>
          <p class="small subtle">${uiText("Исторических записей", "Historical entries")}: ${summary.fitnessRows.length}. ${uiText("Объём и время выше относятся к сохранённым метрикам тренировок.", "Volume and time above include only recorded workout metrics.")}</p>` : ""}
        ${summary.sessions.length ? monthlyComparisonMarkup(summary) : ""}
        ${
          estimated
            ? uiText("<p class=\"month-estimate-note\">≈ Для старых тренировок время восстановлено по отметкам первого и последнего подхода.</p>", "<p class=\"month-estimate-note\">≈ Time for older workouts was estimated from the first and last set.</p>")
            : ""
        }
        ${
          incompleteDuration
            ? `<p class="month-estimate-note">${uiText("Время доступно для", "Time available for")} ${summary.durationWorkouts} ${uiText("из", "of")} ${summary.workouts} ${workoutNoun(summary.workouts)}.</p>`
            : ""
        }
      </div>
      </details>
    </article>
  `;
}

function calendarComparisonMarkup(workingOnly = false, includeJournal = false) {
  const ranges = monthComparisonRanges(nowInMoscow().date, comparisonMode);
  const sessions = state.sessions.filter((session) => session.session_id !== state.currentWorkout?.session_id);
  const sessionIds = new Set(sessions.map((session) => session.session_id));
  const completeSets = state.sets.filter((set) => sessionIds.has(set.session_id));
  const sets = workingOnly ? workingSets(completeSets, classifyWarmups(state.sets, state.sessions)) : completeSets;
  const current = summarizeRange(sessions, sets, ranges.current);
  const previous = summarizeRange(sessions, sets, ranges.previous);
  const durationText = (summary) => summary.workouts === 0 ? uiText("0 мин", "0 min") : summary.durationWorkouts
    ? timeSpentLabel(summary.durationSeconds, summary.estimatedDurationWorkouts > 0) : "—";
  const durationNote = (summary) => summary.durationWorkouts < summary.workouts
    ? `<small>${uiText("Время известно для", "Time known for")} ${summary.durationWorkouts} ${uiText("из", "of")} ${summary.workouts}</small>` : "";
  const countsFor = (period,ordinary) => fitnessJournalCounts(
    rowsForPeriod(fitnessRows(),period).filter(row=>!row.sessionId || sessionIds.has(row.sessionId)),ordinary);
  const historicalCounts = includeJournal && fitnessJournal.visible
    ? [countsFor(ranges.current,current.sets),countsFor(ranges.previous,previous.sets)] : null;
  const rows = [
    [uiText("Тренировки", "Workouts"), formatNumber(current.workouts), formatNumber(previous.workouts)],
    ...(historicalCounts
      ? [[uiText("Всего записей", "Total entries"), ...historicalCounts.map(count=>formatNumber(count.total))],
         [uiText("Силовые подходы", "Strength sets"), ...historicalCounts.map(count=>formatNumber(count.strength))],
         [uiText("Кардио", "Cardio"), ...historicalCounts.map(count=>formatNumber(count.cardio))]]
      : [[workingOnly ? uiText("Рабочие подходы", "Working sets") : uiText("Подходы", "Sets"), formatNumber(current.sets), formatNumber(previous.sets)]]),
    [uiText("Объём, кг", "Volume, kg"), formatNumber(current.volume), formatNumber(previous.volume)],
    [uiText("Время в зале", "Time in gym"), durationText(current) + durationNote(current), durationText(previous) + durationNote(previous)]
  ];
  return `<section class="section card calendar-comparison" aria-label="${uiText("Сравнение текущего и прошлого месяца", "Current and previous month")}">
    <h2>${uiText("Этот месяц и прошлый", "This month vs last")}</h2>
    <div class="segmented-control comparison-modes" role="group" aria-label="${uiText("Период сравнения", "Comparison period")}"><button type="button" data-comparison="elapsed" class="${comparisonMode === "elapsed" ? "active" : ""}" aria-pressed="${comparisonMode === "elapsed"}">${uiText("Одинаковые даты", "Same dates")}</button><button type="button" data-comparison="full" class="${comparisonMode === "full" ? "active" : ""}" aria-pressed="${comparisonMode === "full"}">${uiText("Весь прошлый месяц", "Full previous month")}</button></div>
    <table><thead><tr><th scope="col">${uiText("Итоги", "Summary")}</th><th scope="col">${formatMonth(ranges.current.startDate.slice(0, 7))}<small>${formatDate(ranges.current.startDate, true)} — ${formatDate(ranges.current.endDate, true)}</small></th><th scope="col">${formatMonth(ranges.previous.startDate.slice(0, 7))}<small>${formatDate(ranges.previous.startDate, true)} — ${formatDate(ranges.previous.endDate, true)}</small></th></tr></thead>
    <tbody>${rows.map(([name, value, prior]) => `<tr><th scope="row">${name}</th><td>${value}</td><td>${prior}</td></tr>`).join("")}</tbody></table>
    <p class="inline-note">${comparisonMode === "elapsed" ? uiText("Одинаковое число календарных дней. Если прошлый месяц короче, обе части ограничены его длиной.", "Same number of days in both months, limited to the length of the shorter month.") : uiText("Текущий месяц до сегодня сравнивается с целым прошлым месяцем; текущие итоги промежуточные.", "This month to date compared with the full previous month. Current totals are provisional.")} ${uiText("По завершённым тренировкам в дневнике.", "Based on completed workouts in your journal.")}</p>
    ${current.estimatedDurationWorkouts || previous.estimatedDurationWorkouts ? uiText("<p class=\"inline-note\">≈ Время старых тренировок восстановлено по отметкам подходов.</p>", "<p class=\"inline-note\">≈ Time for older workouts is estimated from set timestamps.</p>") : ""}
  </section>`;
}

const wideJournal=matchMedia("(min-width: 1150px)");
wideJournal.addEventListener("change",()=>{
  const details=document.querySelector(".journal-compare");
  if (details) details.open=wideJournal.matches || !!journalUi.compareOpen;
});
function historyView() {
  const today = nowInMoscow().date;
  const minimum = [...state.sessions.map(session=>session.local_date),...fitnessRows().map(row=>row.day)].sort()[0] || today;
  const range = analyticsRange(journalUi.period, today, minimum);
  const sessions = journalSessions(state.sessions, range, state.currentWorkout?.session_id);
  const sessionIds = new Set(sessions.map(session=>session.session_id));
  const historical = rowsForPeriod(fitnessRows(),range).filter(row=>!row.sessionId || sessionIds.has(row.sessionId));
  const months = monthsWithJournal(monthlyHistory(sessions, state.sets),historical);
  const counts = fitnessJournalCounts(historical,months.reduce((sum,month)=>sum+month.sets,0));
  const shown = months.slice(0, journalUi.monthsVisible);
  if (shown.length && journalUi.initialMonth!==journalUi.period) {
    journalUi.openMonths.add(shown[0].month);
    journalUi.initialMonth=journalUi.period;
  }
  return `<section class="screen history-screen journal-screen">
    ${progressHeader("history", `${sessions.length} ${workoutNoun(sessions.length)}`)}
    <div class="journal-layout">
    <div class="journal-entries">
    <div class="section journal-toolbar"><label for="journal-period">${uiText("Период", "Period")}</label><select id="journal-period">${ANALYTICS_PERIODS.map((period) => `<option value="${period.id}" ${journalUi.period === period.id ? "selected" : ""}>${period.id === "all" ? uiText("За всё время", "All time") : period.label}</option>`).join("")}</select><span class="small subtle">${chartDateRange(range)}</span></div>
    ${!fitnessJournal.visible && fitnessArchive.visible ? uiText("<a class=\"text-button section\" href=\"#/archive\">Исторические записи</a>", "<a class=\"text-button section\" href=\"#/archive\">Historical entries</a>") : ""}
    ${fitnessJournal.visible ? `<p class="small subtle fit-journal-period-note" data-journal-visible-records="${counts.total}">${fitnessCountsLabel(counts)} · ${uiText("исторических записей", "historical entries")}: ${historical.length}</p>
      ` : ""}
    <div class="journal-controls">
      <details class="quick-tool journal-picker" ${journalUi.dateOpen?"open":""}><summary>${uiText("Перейти к дате", "Go to date")}</summary>
      <form class="date-range-form" id="journal-date-form">
        <label for="journal-day">${uiText("Дата в журнале", "Journal date")}<span class="date-range-control"><input id="journal-day" name="day" type="date" value="${escapeHtml(journalUi.day)}" min="${minimum}" max="${today}" required></span></label>
        <button class="button secondary" type="submit">${uiText("Открыть дату", "Open date")}</button>
      </form></details>
      <details class="quick-tool journal-compare" ${wideJournal.matches||journalUi.compareOpen?"open":""}><summary>${uiText("Сравнить месяцы", "Compare months")}</summary>
        ${calendarComparisonMarkup(false,true)}
      </details>
    </div>
    ${state.currentWorkout ? uiText("<a class=\"active-session-link\" href=\"#/workout\">Тренировка идёт · продолжить →</a>", "<a class=\"active-session-link\" href=\"#/workout\">Workout in progress · resume →</a>") : ""}
    <div class="section month-history-list">${shown.map((month) => `<details class="journal-month" data-month="${month.month}" ${journalUi.openMonths.has(month.month) ? "open" : ""}><summary><span><strong>${formatMonth(month.month)}</strong><small>${month.workouts} ${workoutNoun(month.workouts)} · ${month.fitnessRows?.length
      ? fitnessCountsLabel(fitnessJournalCounts(month.fitnessRows,month.sets)) : `${month.sets} ${russianPlural(month.sets,uiText("подход", "set"),uiText("подхода", "sets"),uiText("подходов", "sets"))}`}</small></span><span class="month-disclosure" aria-hidden="true">⌄</span></summary>${monthHistoryMarkup(month)}</details>`).join("") || uiText("<div class=\"empty-state\">В этом периоде тренировок пока нет. Выбери другой период или начни новую тренировку.</div>", "<div class=\"empty-state\">No workouts in this period. Pick a different period or start a workout.</div>")}</div>
    ${months.length > shown.length ? uiText("<button class=\"button secondary full journal-more\" id=\"journal-more\" type=\"button\">Показать предыдущие месяцы</button>", "<button class=\"button secondary full journal-more\" id=\"journal-more\" type=\"button\">Show earlier months</button>") : ""}
    </div></div>
    </section>`;
}

function wireJournal() {
  document.querySelector("#journal-date-form")?.addEventListener("submit", (event) => {
    event.preventDefault();
    const date = event.currentTarget.elements.namedItem("day");
    if (date.reportValidity()) location.hash = "#/day/" + date.value;
  });
  document.querySelector("#journal-period")?.addEventListener("change", (event) => {
    journalUi.period = event.target.value;
    journalUi.monthsVisible = 3;
    render();
  });
  document.querySelector("#journal-more")?.addEventListener("click", () => {
    journalUi.monthsVisible += 3;
    render();
  });
}

function compareLoadLabel(weight,points) {
  const match=points.flatMap(p=>p.sets).filter(s=>s.weight_effective_kg===weight);
  const labels=new Set(match.map(set=>loadPresentation(set).text));
  if (labels.size===1 && match.length && loadPresentation(match[0]).detail)
    return [...labels][0]+" · "+loadPresentation(match[0]).detail;
  if (labels.size>1) return formatNumber(weight)+uiText(" кг суммарно", " kg total");
  return weight > 0 ? `${formatNumber(weight)} ${uiText("кг", "kg")}` : uiText("0 кг в записи", "0 kg recorded");
}

function sessionComparisonMarkup(exercise, series, {controls=true}={}) {
  const analysis = compareExerciseSessions(series, analyticsUi.compare);
  if (!analysis) return `<section class="card analysis-comparison" aria-labelledby="analysis-comparison-title">
    <h2 id="analysis-comparison-title">${uiText("Сравнение тренировок", "Compare workouts")}</h2>
    <p class="inline-note">${uiText("В выбранном периоде нужны две тренировки с этим упражнением.", "Two workouts with this exercise are needed in this period.")}</p></section>`;

  const {baseline, right, loads, match} = analysis;
  const dateLabel = point => `${formatDate(point.date)}${point.time ? " · " + point.time.slice(0,8) : ""}`;
  const fullOptionLabels = controls ? chartSessionLabels(series) : [];
  const minuteCounts = new Map();
  for (const point of controls?series:[]) {
    const key = point.date + point.time?.slice(0,5);
    minuteCounts.set(key,(minuteCounts.get(key) || 0) + 1);
  }
  const selectLabels = new Map((controls?series:[]).map((point,index) => {
    const key = point.date + point.time?.slice(0,5);
    const date = point.date.split("-").reverse().join(".");
    return [point.sessionId, minuteCounts.get(key) > 1 ? fullOptionLabels[index] :
      date + (point.time ? " · " + point.time.slice(0,5) : "")];
  }));
  const options = (point, other) => !controls?"":[...series].reverse().map(option =>
    `<option value="${escapeHtml(option.sessionId)}" ${option === point ? "selected" : ""} ${option === other ? "disabled" : ""}>${escapeHtml(selectLabels.get(option.sessionId))}</option>`
  ).join("");
  const seriesSource = (point, letter) => `<div class="analysis-source">
    <a href="#/session/${encodeURIComponent(point.sessionId)}"><span class="analysis-marker">${letter}</span><span>${escapeHtml(dateLabel(point))}</span><span aria-hidden="true">↗</span></a>
    <div class="analysis-source-sets">${numberedExerciseSets(point.sets,
      setsForSession(point.sessionId).filter(set => !set.pending_delete && statisticsExerciseId(set.exercise_id) === exercise.exercise_id))
      .map(({set, sequence}) => `<span><span class="analysis-set-number">${escapeHtml(sequence ?? set.set_number ?? "—")}.</span>
        <b>${loadPresentation(set).text} × ${escapeHtml(set.reps)}</b>
        ${loadPresentation(set).detail?`<small>${loadPresentation(set).detail}</small>`:""}
        ${sequence !== null ? `<small class="set-source-number">${uiText("Исходный №", "Original no.")} ${escapeHtml(set.set_number ?? "—")}</small>` : ""}</span>`).join("")}</div>
    <small class="analysis-stored-strength">e1RM: ${escapeHtml(strengthReading(point))}</small>
  </div>`;
  return `<section class="card analysis-comparison" aria-labelledby="analysis-comparison-title">
    <div class="analysis-card-header">
      <h2 id="analysis-comparison-title">${uiText("Сравнение тренировок", "Compare workouts")}</h2>
      <button class="button ghost analysis-swap" id="comparison-swap" type="button" aria-label="${uiText("Поменять тренировки местами", "Swap workouts")}">⇄</button>
    </div>
    <p class="analysis-exercise-name">${escapeHtml(uiExercise(exercise) || "")}</p>
    <div class="analysis-pair-select">
      <label class="analytics-select"><span><b class="analysis-marker">${uiText("А", "A")}</b> ${uiText("Базовая", "Baseline")}</span>
        <select class="gym-control" id="comparison-left">${options(baseline,right)}</select>
      </label>
      <label class="analytics-select"><span><b class="analysis-marker">${uiText("Б", "B")}</b> ${uiText("Сравниваемая", "Comparison")}</span>
        <select class="gym-control" id="comparison-right">${options(right,baseline)}</select>
      </label>
    </div>
    ${match ? `<div class="analysis-match" data-comparable="${match.delta !== null}">
      <label class="analytics-select"><span>${uiText("Вес в обеих тренировках", "Weight in both workouts")}</span>
        <select class="gym-control" id="comparison-load">${loads.map(weight => `<option value="${weight}" ${weight === match.weight ? "selected" : ""}>${compareLoadLabel(weight,[baseline,right])}</option>`).join("")}</select>
      </label>
      <div class="analysis-match-score" aria-live="polite">
        ${match.delta === null ? `<strong>${uiText("Разное число подходов", "Different set counts")}</strong><span>${uiText("Суммы повторов показаны для каждой тренировки.", "Total reps are shown for each workout.")}</span>`
          : `<strong data-comparison-delta="${match.delta}">${match.delta===0?uiText("Столько же повторов", "Same reps"):`${formatSignedNumber(match.delta)} <small>${russianPlural(Math.abs(match.delta),uiText("повтор", "rep"),uiText("повтора", "reps"),uiText("повторов", "reps"))}</small>`}</strong><span>${uiText("Б", "B")} − ${uiText("А", "A")} · ${match.a.sets} ${russianPlural(match.a.sets,uiText("подход", "set"),uiText("подхода", "sets"),uiText("подходов", "sets"))} ${uiText("в каждой", "in each")}</span>`}
      </div>
      <div class="analysis-repeat-bars">
        ${[[match.a,uiText("А", "A")],[match.b,uiText("Б", "B")]].map(([group,letter]) => `<div>
          <span class="analysis-marker">${letter}</span>
          <span class="analysis-repetition-track" aria-hidden="true"><i style="--repetition-share:${group.reps / Math.max(match.a.reps,match.b.reps) * 100}%"></i></span>
          <strong>${group.reps} ${uiText("повт.", "reps")}</strong><span>${group.sets} ${uiText("подх.", "sets")}</span>
        </div>`).join("")}
      </div>
    </div>` : uiText("<p class=\"analysis-no-match\">У этой пары нет одинакового записанного веса. Ниже можно сверить обе серии.</p>", "<p class=\"analysis-no-match\">These workouts have no matching weight. Compare the sets below.</p>")}
    <div class="analysis-source-links" aria-label="${uiText("Исходные записи", "Source entries")}">
      <a class="text-link" href="#/session/${encodeURIComponent(baseline.sessionId)}">${uiText("Тренировка А", "Workout A")} ↗</a>
      <a class="text-link" href="#/session/${encodeURIComponent(right.sessionId)}">${uiText("Тренировка Б", "Workout B")} ↗</a>
    </div>
    <details class="analysis-source-details" id="comparison-source-sets" ${analyticsUi.comparisonSetsOpen ? "open" : ""}>
      <summary>${analyticsUi.workingOnly ? uiText("Рабочие подходы этой пары", "Working sets in these workouts") : uiText("Все подходы этой пары", "All sets in these workouts")}</summary>
      <div class="analysis-source-pair">${seriesSource(baseline,uiText("А", "A"))}${seriesSource(right,uiText("Б", "B"))}</div>
    </details>
  </section>`;
}

function emptyAnalyticsMetric(series, data, range) {
  if (analyticsUi.metric === "calculatedE1rm") {
    const message = calculatedE1rm.availability === "loading" ? uiText("Загружаем проверенные оценки…", "Loading verified estimates…") :
      calculatedE1rm.availability === "failed" ? uiText("Не удалось загрузить проверенные оценки. Обнови данные при подключении.", "Could not load verified estimates. Refresh when online.") :
      uiText("За этот период нет подтверждённых расчётов для выбранного упражнения и фильтра подходов. Для оценки нужны известные килограммы, способ учёта веса и допустимое число повторов.", "No verified estimates for this period, exercise and set filter. Estimates need confirmed kilograms, a known load basis and a supported rep count.");
    return `<div class="empty-state compact analytics-metric-empty" data-calculated-e1rm-empty><p>${message}</p></div>`;
  }
  if (analyticsUi.metric !== "e1rm" || !analyticsUi.exerciseId) {
    return uiText("<div class=\"empty-state compact\">За выбранный период нет данных для этой метрики.</div>", "<div class=\"empty-state compact\">This metric has no data in this period.</div>");
  }

  const hasWeight = series.some(point => Number.isFinite(point.bestWeight) && point.bestWeight > 0);
  const alternative = hasWeight ? "bestWeight" : series.some(point => point.setCount > 0) ? "setCount" : null;
  let message = uiText("За выбранный период для этого упражнения нет сопоставимых подходов.", "No comparable sets for this exercise in this period.");
  if (series.length) {
    message = uiText("У подходов за выбранный период нет сохранённого e1RM.", "These sets have no saved e1RM.");
  } else {
    const legacySessions = new Set(data.sessions.filter(isLegacyFitnessPoint).map(session => session.session_id));
    const exerciseId = statisticsExerciseId(analyticsUi.exerciseId);
    if (data.sets.some(set => !set.pending_delete && legacySessions.has(set.session_id) &&
      statisticsExerciseId(set.exercise_id) === exerciseId && inDateRange(set.local_date, range))) {
      message = uiText("В журнале есть исторические подходы. Для точек графика нужна подтверждённая база нагрузки.", "The journal contains historical sets. They need a verified load basis to appear on this chart.");
    }
  }

  return `<div class="empty-state compact analytics-metric-empty" data-e1rm-empty>
    <p>${message}</p>
    ${alternative ? `<button type="button" class="button secondary" id="analytics-empty-action" value="${alternative}">${hasWeight ? uiText("Показать лучший вес", "Show best weight") : uiText("Показать подходы", "Show sets")}</button>` : ""}
  </div>`;
}

function calculationEvidence(points) {
  return JSON.stringify(points.map(point => [point.sessionId,point.date,point.time,point.calculatedE1rm,
    point.sets.map(set => [set.set_id,set.weight_effective_kg,set.reps])]));
}

function prepareProgressChart(context,data,scopedSets,previous = null) {
  const { range, exerciseOptions } = context;
  const exerciseId = analyticsUi.exerciseId;
  const metricKey = analyticsUi.metric;
  const isCalculated = metricKey === "calculatedE1rm";
  const reused = previous && previous.exerciseId === exerciseId;
  const selectedSeries = reused ? previous.selectedSeries : exerciseId
    ? exerciseSeries(scopedSets, exerciseId, range, data.sessions)
    : [];
  const displayedSeries = isCalculated
    ? reused && previous.metricKey === metricKey ? previous.displayedSeries
      : calculatedE1rmSeries(calculatedE1rm.rows ?? [], scopedSets, exerciseId, range)
    : selectedSeries;
  if (expandedNavigation?.calculationEvidence !== undefined) {
    expandedNavigation.invalid = !isCalculated || expandedNavigation.calculationEvidence !== calculationEvidence(displayedSeries);
    if (expandedNavigation.invalid) document.querySelector("#expanded-progress-chart[open]")?.close();
  }
  const metricPoints = displayedSeries.filter(point => point[metricKey] != null && Number.isFinite(Number(point[metricKey])));
  return { range, exerciseOptions, source:state, data, scopedSets, exerciseId, metricKey, selectedExercise:exerciseById(exerciseId),
    selectedSeries, displayedSeries, metricPoints };
}

function canSelectProgressRange({metricPoints, range}, fit) {
  return metricPoints.length > 1 && range.startDate !== range.endDate &&
    (!fit || metricPoints[0].date !== metricPoints.at(-1).date);
}

function progressChartMarkup(chart) {
  const {exerciseId,exerciseOptions,selectedExercise,selectedSeries,metricPoints,metricKey,data,range} = chart;
  const selectedMetric = ANALYTICS_METRICS[metricKey];
  const isCalculated = metricKey === "calculatedE1rm";
  const metricValues = metricPoints.map(point => Number(point[metricKey]));
  const latestValue = metricValues.at(-1);
  const bestValue = metricValues.length ? Math.max(...metricValues) : null;
  const firstValue = metricValues[0];
  const canFitChart = metricPoints.length > 1;
  const canSelectRange = canSelectProgressRange(chart,analyticsUi.fitChart);
  return `
        <div class="analytics-chart-heading">
          <h2>${uiText("Динамика упражнения", "Exercise trend")}</h2>
          ${metricValues.length ? `<span class="analytics-sample">${metricValues.length} ${workoutNoun(metricValues.length)} ${uiText("в графике", "on chart")}</span>` : ""}
          ${selectedExercise ? `<button type="button" id="open-expanded-progress-chart" class="button secondary" aria-haspopup="dialog"${metricValues.length ? " disabled" : ""}>${uiText("Развернуть", "Expand")}</button>` : ""}
        </div>
        ${exerciseOptions.length ? `<div class="chart-control-group" aria-label="${uiText("Упражнение и метрика", "Exercise and metric")}">
          <label class="analytics-select">${uiText("Упражнение", "Exercise")}
            <select id="analytics-exercise" class="gym-control">
              ${exerciseOptions.map(({exercise,sessions})=>`<option value="${escapeHtml(exercise.exercise_id)}" ${exercise.exercise_id===exerciseId?"selected":""}>${escapeHtml(uiExercise(exercise))} · ${sessions}</option>`).join("")}
            </select>
          </label>
          <label class="analytics-select">${uiText("Метрика", "Metric")}
            <select id="analytics-metric" class="gym-control">
              ${Object.entries(ANALYTICS_METRICS).filter(([key])=>key!=="calculatedE1rm" || calculatedE1rm.visible || isCalculated).map(([key,metric])=>`<option value="${key}" ${metricKey===key?"selected":""}>${metric.label}</option>`).join("")}
            </select>
          </label>
        </div>` : ""}

        ${canFitChart || analyticsUi.chartRange || selectedSeries.length > 1 ? `<div class="chart-explore-tools">
          ${canFitChart ? `<button type="button" id="fit-chart-points" class="button secondary" aria-pressed="${analyticsUi.fitChart}">${analyticsUi.fitChart ? uiText("Весь период", "Full period") : uiText("К точкам", "Data points")}</button>` : ""}
          ${selectedSeries.length > 1 ? uiText("<button type=\"button\" id=\"analysis-compare-jump\" class=\"button ghost\">Сравнить ↓</button>", "<button type=\"button\" id=\"analysis-compare-jump\" class=\"button ghost\">Compare ↓</button>") : ""}
          ${canSelectRange ? `<button type="button" id="select-chart-range" class="button secondary" aria-pressed="${chartSelecting}">${chartSelecting ? uiText("Отменить выделение", "Cancel selection") : uiText("Выделить участок", "Select range")}</button>` : ""}
          ${analyticsUi.chartRange ? `<button type="button" id="reset-chart-range" class="button secondary">${uiText("Сбросить выделение", "Clear selection")}</button><span class="small subtle">${chartDateRange(analyticsUi.chartRange)}</span>` : ""}
          ${canSelectRange ? `<p class="inline-note">${chartSelecting ? uiText("Нажми и протяни по графику от одной даты до другой.", "Drag across the chart from one date to another.") : selectedMetric.chartType==="bar"?uiText("Нажми на столбец для просмотра.", "Select a bar to view it."):uiText("Точка открывает тренировку.", "Select a point to open its workout.")}</p>` : ""}
        </div>` : ""}
        ${
          metricValues.length > 0
            ? `
              <p class="chart-message" role="status"></p><div class="chart-container ${chartSelecting && canSelectRange ? 'chart-selecting' : ''}">
                <canvas
                  id="progress-chart"
                  role="img"
                  aria-label="${escapeHtml(selectedMetric.label)} ${uiText("по тренировкам для упражнения", "by workout for")} ${escapeHtml(uiExercise(selectedExercise) || "")}"
                ></canvas>
                ${chartSelecting && canSelectRange ? '<div class="chart-brush" aria-hidden="true" hidden></div>' : ""}
              </div>
              <div class="analytics-summary">
                <div><span>${uiText("Последняя точка", "Latest point")}</span><strong>${analyticsMetricValue(latestValue, selectedMetric.unit)}</strong></div>
                <div><span>${uiText("Максимум периода", "Period high")}</span><strong>${analyticsMetricValue(bestValue, selectedMetric.unit)}</strong></div>
                <div><span>${uiText("Первая", "First")} → ${uiText("последняя", "latest")}</span><strong>${metricValues.length > 1 ? analyticsDeltaMarkup(latestValue, firstValue) : "—"}</strong></div>
              </div>
              <p class="chart-note" data-progress-caption>${
                metricKey === "e1rm"
                  ? uiText("Точка — лучший сохранённый e1RM за тренировку.", "Each point shows the best saved e1RM for a workout.")
                  : isCalculated
                    ? `${uiText("Точка — лучший проверенный расчёт за тренировку. Формула Эпли, 1–12 повторов", "Best verified estimate per workout. Epley formula, 1–12 reps")} · ${CALCULATED_E1RM_FORMULA}. ${uiText("Источник точки можно открыть в журнале.", "Open the original set in the journal.")}`
                  : metricKey === "bestWeight"
                    ? uiText("Одна точка — максимальный эффективный вес в упражнении за тренировку.", "Each point shows the heaviest effective load for this exercise in one workout.")
                    : metricKey === "volume"
                      ? uiText("Столбец — суммарный объём упражнения за тренировку.", "Each bar shows exercise volume in one workout.")
                      : analyticsUi.workingOnly ? uiText("Столбец — оценка числа рабочих подходов за тренировку.", "Each bar shows the estimated number of working sets per workout.") : uiText("Столбец — количество всех записанных подходов за тренировку.", "Each bar shows all sets logged in one workout.")
              } ${metricValues.length>1 && selectedMetric.chartType==="line" ? uiText("Пунктир — среднее за 3 тренировки.", "The dashed line is the 3-workout average.") : ""}</p>
            `
            : emptyAnalyticsMetric(selectedSeries, data, range)
        }
  `;
}

function progressChartTable({selectedSeries,metricPoints,metricKey}) {
  const metric = ANALYTICS_METRICS[metricKey];
  return chartDataMarkup(metricKey === "e1rm" ? selectedSeries : metricPoints,
    [[metric.label, metricKey === "e1rm" ? strengthReading : point=>formatNumber(point[metricKey])],
      [metricKey === "calculatedE1rm" ? uiText("Подтверждённые подходы, кг × повторы", "Verified sets, kg × reps") :
        analyticsUi.workingOnly ? uiText("Рабочая серия, кг × повторы", "Working sets, kg × reps") : uiText("Все подходы, кг × повторы", "All sets, kg × reps"),point=>seriesText(point.sets)]],
    uiText("Значения основной метрики", "Metric values"));
}

function progressView() {
  if (analyticsUi.metric === "calculatedE1rm" && ["hidden","disabled"].includes(calculatedE1rm.availability)) {
    analyticsUi.metric = "e1rm";
  }
  const data = completedData(state);
  const context = analyticsContext(data);
  const { minimumDate, range, today } = context;
  const report = reportForDisplay(buildReport(state, { range, overviewOnly:true, includeWarmupsInRecords: !analyticsUi.workingOnly }));
  const scopedSets = analyticsSets(data.sets);
  const summary = summarizeRange(data.sessions, scopedSets, range);
  const previousSummary = range.previous && minimumDate <= range.previous.startDate
    ? summarizeRange(data.sessions, scopedSets, range.previous)
    : null;
  progressChart = prepareProgressChart(context,data,scopedSets);
  const { selectedExercise, selectedSeries } = progressChart;
  const progress = rankExerciseProgress(scopedSets, state.exercises, range).slice(0, 5);
  const muscleGroups = muscleGroupDistribution(scopedSets, state.exercises, range).slice(0, 7);
  const activity = rhythmRecords(data, fitnessRows());
  const activityStart = analyticsUi.period === "all" && !analyticsUi.chartRange && !analyticsUi.customRange
    ? activity.sourceRanges.reduce((earliest, source) => source.startDate < earliest ? source.startDate : earliest, range.startDate)
    : range.startDate;
  const activityRange = { startDate: activityStart, endDate: range.endDate };
  const rangeKey = range.startDate + "/" + range.endDate;
  if (activityUi.rangeKey !== rangeKey) activityUi = { rangeKey, year: null, month: null, day: null };
  const rhythm = rhythmCalendar(activity, activityRange, activityUi);
  const dateDraft=analyticsUi.rangeDraft || range;

  return `
    <section class="screen progress-screen history-screen">
      ${progressHeader("progress")}
      <nav class="analytics-jumps" aria-label="${uiText("Перейти к разделу аналитики", "Go to analytics section")}">
        <button data-jump="progress-chart-card">${uiText("График", "Chart")}</button><button data-jump="analysis-comparison-title">${uiText("Сравнение", "Compare")}</button><button data-jump="activity-rhythm">${uiText("Ритм", "Rhythm")}</button>
      </nav>
      <div class="analytics-overview">
      <div class="analytics-period-panel">
      <section class="section analytics-toolbar" aria-label="${uiText("Период аналитики", "Analytics period")}">
        <div class="segmented-control">
          ${ANALYTICS_PERIODS.map((period) => {
            const available = periodAvailability(period.id, minimumDate, today);
            return `
              <button
                type="button"
                data-analytics-period="${period.id}" aria-pressed="${!analyticsUi.chartRange && !analyticsUi.customRange && analyticsUi.period === period.id}"
                class="${!analyticsUi.chartRange && !analyticsUi.customRange && analyticsUi.period === period.id ? "active" : ""}"
                ${available ? "" : uiText("disabled title=\"Пока недостаточно данных\"", "disabled title=\"Not enough data yet\"")}
              >${period.label}</button>
            `;
          }).join("")}
        </div>
        <details class="custom-chart-period" ${analyticsUi.rangeOpen?"open":""}>
          <summary id="custom-period-toggle" class="button secondary">${uiText("Свой период…", "Custom range…")}</summary>
          <form id="analytics-range-form" class="date-range-form">
            <label>${uiText("С", "From")}<span class="date-range-control"><input id="analytics-start" type="date" name="start" value="${escapeHtml(dateDraft.startDate)}" max="${today}" required></span></label>
            <label>${uiText("По", "To")}<span class="date-range-control"><input id="analytics-end" type="date" name="end" value="${escapeHtml(dateDraft.endDate)}" max="${today}" required></span></label>
            <button class="button secondary" type="submit">${uiText("Применить", "Apply")}</button>
            ${analyticsUi.customRange ? uiText("<button class=\"button secondary\" type=\"button\" id=\"reset-custom-period\">Сбросить свои даты</button>", "<button class=\"button secondary\" type=\"button\" id=\"reset-custom-period\">Reset custom dates</button>") : ''}
          </form>
        </details>
        <label class="analytics-select analytics-set-scope">${uiText("Подходы в аналитике", "Sets in analytics")}
          <select class="gym-control" id="analytics-set-scope">
            <option value="working" ${analyticsUi.workingOnly ? "selected" : ""}>${uiText("Рабочие · оценка", "Working · estimated")}</option>
            <option value="all" ${analyticsUi.workingOnly ? "" : "selected"}>${uiText("Все записанные", "All logged")}</option>
          </select>
        </label>
        <div class="analytics-period-dates small subtle"><span>${chartDateRange(range)}</span>${previousSummary ? `<span>${uiText("Сравнение с", "Compare with")} ${chartDateRange(range.previous)}</span>` : ""}</div>
      </section>

      <section class="section analytics-kpis" aria-label="${uiText("Сводка за период", "Period overview")}">
        <div class="metric analytics-kpi">
          <span>${uiText("Тренировки", "Workouts")}</span>
          <strong>${summary.workouts}</strong>
          ${previousSummary ? analyticsDeltaMarkup(summary.workouts, previousSummary.workouts) : ""}
        </div>
        <div class="metric analytics-kpi">
          <span>${analyticsUi.workingOnly ? uiText("Рабочие подходы", "Working sets") : uiText("Все подходы", "All sets")}</span>
          <strong>${summary.sets}</strong>
          ${previousSummary ? analyticsDeltaMarkup(summary.sets, previousSummary.sets) : ""}
        </div>
        <div class="metric analytics-kpi">
          <span>${uiText("Время в зале", "Time in gym")}</span>
          <strong>${summary.durationWorkouts ? timeSpentLabel(summary.durationSeconds, summary.estimatedDurationWorkouts > 0) : "—"}</strong>
          ${previousSummary ? analyticsTimeDeltaMarkup(summary, previousSummary) : ""}
        </div>
        <div class="metric analytics-kpi">
          <span>${analyticsUi.workingOnly ? uiText("Рабочий объём, кг", "Working volume, kg") : uiText("Объём, кг", "Volume, kg")}</span>
          <strong>${formatNumber(summary.volume)}</strong>
          ${previousSummary ? analyticsDeltaMarkup(summary.volume, previousSummary.volume) : ""}
        </div>
      </section>

      </div></div>
      <div class="analytics-workspace"><div class="analytics-chart-column">
      <section class="section analytics-card card" id="progress-chart-card">${progressChartMarkup(progressChart)}</section>
      ${progressChartTable(progressChart)}
      </div>
      <aside class="analytics-analysis-rail" aria-label="${uiText("Сравнение и контекст", "Comparison and context")}">
      ${sessionComparisonMarkup(selectedExercise, selectedSeries)}
      <section class="section analytics-secondary-grid">
        ${calendarComparisonMarkup(analyticsUi.workingOnly)}
        ${rhythmMarkup(rhythm, activityUi.day, { formatNumber, formatDate, formatMonth, escapeHtml })}
        <div class="analytics-card card">
          <div class="section-heading">
            <div>
              <p class="eyebrow">${uiText("Динамика", "Trends")}</p>
              <h2>${uiText("Прогресс упражнений", "Exercise progress")}</h2>
            </div>
            <span class="small subtle">${uiText("по e1RM", "by e1RM")}</span>
          </div>
          ${
            progress.length
              ? `<div class="rank-list">
                  ${progress.map((item) => {
                    const width = Math.min(100, Math.max(4, Math.abs(item.changePercent || 0) * 4));
                    return `
                      <a class="rank-row" href="#/exercise/${encodeURIComponent(item.exerciseId)}">
                        <div>
                          <strong>${escapeHtml(item.name)}</strong>
                          <span>${item.sessions} ${uiText("тренировок", "workouts")}</span>
                        </div>
                        <span class="rank-change ${item.changePercent >= 0 ? "positive" : "negative"}">
                          ${item.changePercent > 0 ? "+" : ""}${formatNumber(item.changePercent)}%
                        </span>
                        <i style="--rank-width: ${width}%"></i>
                      </a>
                    `;
                  }).join("")}
                </div>`
              : uiText("<div class=\"empty-state compact\">Нужно минимум четыре тренировки одного упражнения.</div>", "<div class=\"empty-state compact\">At least four workouts with this exercise are needed.</div>")
          }
        </div>

        <div class="analytics-card card">
          <div class="section-heading">
            <div>
              <p class="eyebrow">${uiText("Баланс", "Balance")}</p>
              <h2>${uiText("Нагрузка по группам", "Load by muscle group")}</h2>
            </div>
            <span class="small subtle">${analyticsUi.workingOnly ? uiText("по рабочим подходам", "working sets") : uiText("по всем подходам", "all sets")}</span>
          </div>
          ${
            muscleGroups.length
              ? `<div class="muscle-bars">
                  ${muscleGroups.map((item) => `
                    <div class="muscle-row">
                      <div><strong>${escapeHtml(muscleGroupLabel(item.group))}</strong><span>${item.setCount} ${uiText("подх.", "sets")}</span></div>
                      <div class="muscle-track"><i style="--muscle-share: ${item.share}%"></i></div>
                      <span>${Math.round(item.share)}%</span>
                    </div>
                  `).join("")}
                </div>`
              : uiText("<div class=\"empty-state compact\">За выбранный период нет подходов.</div>", "<div class=\"empty-state compact\">No sets in this period.</div>")
          }
        </div>
      </section>
      </aside>
      <div class="analytics-findings">
      <section class="section card progress-insights"><div class="section-heading"><h2>${uiText("Что изменилось", "What changed")}</h2><a class="text-link" href="#/reports">${uiText("Все отчёты", "All reports")} →</a></div><ul class="insight-list">${report.insights.map(i => `<li><a href="${i.sessionId ? `#/session/${i.sessionId}` : '#/reports'}">${escapeHtml(i.text)} ↗</a></li>`).join("")}</ul><button class="button secondary" type="button" id="report-current-range">${uiText("Отчёт за выбранный период", "Report for this period")}</button></section>
      <section class="section card"><h2>${uiText("Личные рекорды", "Personal records")}</h2>${recordsMarkup(report)}</section>
      <details class="metric-explainer"><summary>${uiText("Как читать расчётный максимум (e1RM)", "How to read estimated one-rep max (e1RM)")}</summary><p>${uiText("График показывает сохранённые расчётные значения. Для новых подходов применяется формула Эпли. Сравнивай результаты одного упражнения на сопоставимом оборудовании.", "The chart shows saved estimates. New sets use the Epley formula. Compare the same exercise on equivalent equipment.")}</p></details>
      </div>
      </div>
    </section>
  `;
}

function activityMonthView(requested) {
  const today = nowInMoscow().date;
  const data = completedData(state);
  const historical = fitnessRows();
  const model = activityMonth(rhythmRecords(data, historical), today, requested);
  const { date } = model.selected;
  const sessions = journalSessions(data.sessions, {startDate: date, endDate: date}).reverse();
  const unlinked = historical.filter(row => row.day === date && !row.sessionId);
  const monthButton = (id, label, target, content) => `<button id="calendar-${id}" type="button" class="calendar-control" aria-label="${label}" ${target ? `data-calendar-target="${target}"` : "disabled"}>${content}</button>`;
  return `<section class="screen activity-month-screen">
    <header class="activity-month-heading"><h1 id="calendar-heading" class="screen-title" tabindex="-1">${uiText("Календарь", "Calendar")}</h1>
      <a class="text-link" href="#/progress/rhythm">${uiText("Ритм активности", "Activity rhythm")} ${uiIcon("arrow")}</a></header>
    <div class="activity-month-layout">
      <section class="card activity-month-card" aria-labelledby="calendar-month-title">
        <div class="calendar-month-heading">
          <h2 id="calendar-month-title" aria-live="polite">${escapeHtml(formatMonth(model.month.key))}</h2>
          <div class="calendar-month-controls">
            ${monthButton("today", uiText("Сегодня", "Today"), today, uiText("Сегодня", "Today"))}
            ${monthButton("previous", uiText("Предыдущий месяц", "Previous month"), model.previous, uiIcon("chevron-left"))}
            ${monthButton("next", uiText("Следующий месяц", "Next month"), model.next, uiIcon("chevron-right"))}
          </div>
        </div>
        <div class="rhythm-day-grid calendar-month-grid" aria-label="${uiText("Дни месяца", "Days of the month")}">
          ${[uiText("Пн", "Mo"), uiText("Вт", "Tu"), uiText("Ср", "We"), uiText("Чт", "Th"), uiText("Пт", "Fr"), uiText("Сб", "Sa"), uiText("Вс", "Su")].map(label => `<span class="rhythm-weekday">${label}</span>`).join("")}
          ${'<span aria-hidden="true"></span>'.repeat(model.firstWeekday)}
          ${model.calendar.map(day => {
            const number = Number(day.date.slice(-2));
            if (day.date > today) return `<span class="calendar-date future" aria-hidden="true">${number}</span>`;
            const level = activityLevel(day.strength, model.maximumStrength);
            const detail = [
              day.workouts && `${day.workouts} ${workoutNoun(day.workouts)}`,
              day.strength && `${day.strength} ${russianPlural(day.strength, uiText("силовой подход", "strength set"), uiText("силовых подхода", "strength sets"), uiText("силовых подходов", "strength sets"))}`,
              day.cardio && `${uiText("Кардио", "Cardio")}: ${day.cardio}`,
            ].filter(Boolean).join(" · ") || uiText("Нет записей", "No entries");
            return `<button type="button" class="calendar-date level-${level}" id="calendar-${day.date}" data-calendar-target="${day.date}"
              ${day.date === today ? 'aria-current="date"' : ""} aria-pressed="${day.date === date}" aria-label="${escapeHtml(formatDate(day.date) + ", " + detail)}">
              <span>${number}</span>${day.cardio || (day.workouts && !day.strength)
                ? `<span class="calendar-date-mark${day.cardio ? " cardio" : ""}" aria-hidden="true"></span>` : ""}
            </button>`;
          }).join("")}
        </div>
        <p class="rhythm-legend calendar-legend">
          <span>${uiText("Силовые подходы · меньше", "Strength sets · fewer")}
            <span aria-hidden="true">${[1, 2, 3, 4].map(level => `<i class="calendar-legend-swatch level-${level}"></i>`).join("")}</span>
            ${uiText("больше", "more")}</span>
          ${model.totals.cardio ? uiText("<span><i class=\"rhythm-cardio-mark\" aria-hidden=\"true\"></i> Кардио</span>", "<span><i class=\"rhythm-cardio-mark\" aria-hidden=\"true\"></i> Cardio</span>") : ""}
        </p>
      </section>
      <section class="card calendar-agenda" aria-labelledby="calendar-agenda-title">
        <h2 id="calendar-agenda-title" aria-live="polite">${escapeHtml(formatDate(date))}</h2>
        <ul class="calendar-agenda-list">
          ${sessions.map(session => {
            const time = session.local_start_time?.match(/^\d{2}:\d{2}/)?.[0];
            const start = time ? isLegacyFitnessPoint(session) ? `${uiText("Первая отметка", "First log")} · ${time}` : time : uiText("Время не указано", "Time unknown");
            const count = sessionSummary(session.session_id).setCount;
            return `<li><a href="#/session/${encodeURIComponent(session.session_id)}/calendar">
              <span><strong>${uiText("Тренировка", "Workout")}</strong><small>${count} ${russianPlural(count, uiText("подход", "set"), uiText("подхода", "sets"), uiText("подходов", "sets"))}</small></span>
              <span class="calendar-agenda-time">${escapeHtml(start)} ${uiIcon("chevron-right")}</span>
            </a></li>`;
          }).join("")}
          ${unlinked.length ? `<li><a href="#/day/${date}/calendar">
            <span><strong>${uiText("Исторические записи", "Historical entries")}</strong><small>${uiText("Время начала не указано", "Start time unknown")}</small></span>${uiIcon("chevron-right")}
          </a></li>` : ""}
        </ul>
        ${!sessions.length && !unlinked.length ? uiText("<p class=\"subtle\">За этот день записей нет.</p>", "<p class=\"subtle\">No entries on this day.</p>") : ""}
      </section>
    </div>
  </section>`;
}

function dayView(date, fromView) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date || "") || !Number.isFinite(Date.parse(`${date}T12:00:00Z`)) || new Date(`${date}T12:00:00Z`).toISOString().slice(0, 10) !== date) return notFoundView(uiText("Дата не найдена", "Date not found"));
  const fromActivity = fromView === "activity";
  const fromCalendar = fromView === "calendar";
  const sessions = journalSessions(state.sessions, { startDate: date, endDate: date }, state.currentWorkout?.session_id);
  const sessionsById = new Map(sessions.map(session=>[session.session_id,sessionSummary(session.session_id)]));
  const historical = fitnessRows().filter(row=>row.day===date && (!row.sessionId || sessionsById.has(row.sessionId)));
  const archived = dayOnlyGroups(historical.filter(row=>!row.sessionId),false);
  const counts = fitnessJournalCounts(historical,[...sessionsById.values()].reduce((sum,summary)=>sum+summary.setCount,0));
  return `<section class="screen day-screen">${fromCalendar ? `<a class="back-link" href="${calendarHref(date)}">← ${uiText("К календарю", "Back to calendar")}</a>` : fromActivity ? uiText("<a class=\"back-link\" href=\"#/progress\">← Активность</a>", "<a class=\"back-link\" href=\"#/progress\">← Activity</a>") : fitnessJournal.visible ? uiText("<a class=\"back-link\" href=\"#/history\">← Журнал тренировок</a>", "<a class=\"back-link\" href=\"#/history\">← Workout journal</a>") :
      uiText("<a class=\"back-link\" href=\"#/dashboard\">← Сегодня</a>", "<a class=\"back-link\" href=\"#/dashboard\">← Today</a>")}<p class="eyebrow">${uiText("Записи за день", "Daily entries")}</p><h1 class="screen-title">${formatDate(date)}</h1>
    ${historical.length ? `<p class="small subtle" data-day-activity-totals>${fitnessCountsLabel(counts)}</p>` : ""}
    <div class="section day-session-list">${sessions.map((session) => {
      const summary = sessionsById.get(session.session_id);
      const attached = fitnessJournalCounts(historical.filter(row=>row.sessionId===session.session_id),summary.setCount);
      const countLabel = attached.cardio ? fitnessCountsLabel(attached) : `${attached.strength} ${russianPlural(attached.strength,uiText("подход", "set"),uiText("подхода", "sets"),uiText("подходов", "sets"))}`;
      const exercises = statisticsExerciseIds(summary.sets.map(set => set.exercise_id));
      return `<article class="card day-session"><div class="section-heading"><h2>${escapeHtml(session.local_start_time)}</h2><a class="text-link" href="#/session/${encodeURIComponent(session.session_id)}${fromActivity ? "/activity" : fromCalendar ? "/calendar" : ""}">${uiText("Подходы и веса", "Sets and weights")} ${uiIcon("arrow")}</a></div><p>${countLabel} · ${formatNumber(summary.volume)} ${uiText("кг", "kg")}</p><ul>${exercises.map((id) => `<li>${escapeHtml(uiExercise(exerciseById(id)) || id)}</li>`).join("")}</ul></article>`;
    }).join("")}
    ${archived.map(group=>`<article class="card fitness-journal-card" data-fitness-program>
      <p class="small subtle">${uiText("Неполная историческая запись", "Partial historical entry")}</p>
      <h2>${escapeHtml(group.program || uiText("Программа в источнике не указана", "No plan in the source"))}</h2>
      <p class="small subtle">${uiText("Исходная дата · границы и время тренировки не установлены.", "Original date · workout boundaries and time are unknown.")}</p>
      ${fitnessRowsMarkup(group.rows,escapeHtml,formatNumber,journalRowTime)}
    </article>`).join("")}
    ${!sessions.length && !archived.length ? uiText("<div class=\"empty-state\">За этот день записей нет.</div>", "<div class=\"empty-state\">No entries on this day.</div>") : ""}</div></section>`;
}

function sessionDetailView(sessionId, linkedSetId, fromView) {
  const session = sessionById(sessionId);
  if (!session) return notFoundView(uiText("Тренировка не найдена", "Workout not found"));

  const summary = sessionSummary(sessionId);
  const grouped = groupBy(summary.sets, set => statisticsExerciseId(set.exercise_id));
  const warmups = classifyWarmups(state.sets, state.sessions);
  const active = sessionId === state.currentWorkout?.session_id;
  const resumable = resumableWorkoutFor(session);
  const returned = fitnessRows().filter(row=>row.sessionId===sessionId);
  const counts = fitnessJournalCounts(returned,summary.setCount);
  const coverage = coverageForDisplay(fitnessPointCoverage(session),returned.length);
  const duration = summary.duration.seconds;
  const durationLabel = duration != null && duration < 60
    ? `${summary.duration.estimated ? "≈ " : ""}${formatDuration(duration)}`
    : timeSpentLabel(duration, summary.duration.estimated);
  const timezone = session.timezone;
  const startLabel = [session.local_start_time, timezone].filter(Boolean).join(" · ");
  const sessionLink = encodeURIComponent(sessionId);
  const back = {
    activity: [`#/day/${encodeURIComponent(session.local_date)}/activity`, uiText("← К записям за день", "← Back to day")],
    calendar: [calendarHref(session.local_date), uiText("← К календарю", "← Calendar")],
    chart: ["#/progress", uiText("← К графику", "← Back to chart")],
  };
  const [backHref, backLabel] = Object.hasOwn(back, fromView) ? back[fromView] : ["#/history", uiText("← Журнал тренировок", "← Workout journal")];
  const report = active ? null : buildReport(reportState(), {
    range: { startDate: session.local_date, endDate: session.local_date },
    sessionId
  });

  return `
    <section class="screen session-screen">
      <a class="back-link session-back" ${fromView === "chart" && expandedNavigation?.view?.sessionId === sessionId ? 'data-return-to-chart' : ""} href="${backHref}">${backLabel}</a>
      <header class="section-cover cover-workout session-cover">
        <div class="session-heading">
          <p class="eyebrow">${active ? uiText("Тренировка в процессе", "Workout in progress") : uiText("Тренировка завершена", "Workout complete")}</p>
          <h1 class="screen-title">${formatDate(session.local_date)}</h1>
          ${startLabel ? `<p class="session-start">${coverage?.legacy ? uiText("Первая отметка LOG", "First log entry") : uiText("Начало в", "Started at")} ${escapeHtml(startLabel)}</p>` : ""}
          ${coverage ? `<p class="session-start">${escapeHtml(fitnessPointCoverageLabel(coverage,counts.cardio ? uiText("записей", "entries") : uiText("подходов", "sets")))}</p>` : ""}
        </div>
        <dl class="session-stats">
          <div><dt>${uiText("Упражнения", "Exercises")}</dt><dd>${summary.exerciseCount}</dd></div>
          <div><dt>${counts.cardio ? uiText("Силовые подходы", "Strength sets") : uiText("Подходы", "Sets")}</dt><dd>${counts.strength}</dd></div>
          <div><dt>${uiText("Объём, кг", "Volume, kg")}</dt><dd>${coverage?.legacy ? "—" : formatNumber(summary.volume)}</dd></div>
          <div><dt>${uiText("Время в зале", "Time in gym")}</dt><dd>${durationLabel}</dd></div>
        </dl>
        ${counts.cardio ? `<p class="small subtle">${fitnessCountsLabel(counts)}</p>` : ""}
      </header>

      <div class="session-layout">
        <section class="session-log" aria-labelledby="session-log-title">
          <h2 id="session-log-title">${uiText("Упражнения и подходы", "Exercises and sets")}</h2>
          <div class="session-exercise-list">
            ${[...grouped.entries()].map(([exerciseId, sets]) => {
              const exercise = exerciseById(exerciseId);
              const name = escapeHtml(uiExercise(exercise) || exerciseId);
              const count = `${sets.length} ${russianPlural(sets.length, uiText("подход", "set"), uiText("подхода", "sets"), uiText("подходов", "sets"))}`;
              return `
                <article class="card session-exercise">
                  <div class="session-exercise-overview">
                    <div class="session-exercise-heading">
                      ${exercise ? exerciseMediaMarkup(exercise) : ""}
                      <div>
                        <h3>${exercise ? `<a href="#/exercise/${encodeURIComponent(exerciseId)}">${name}</a>` : name}</h3>
                        <p>${count}${coverage?.legacy ? "" : ` · ${formatNumber(sumVolume(sets))} ${uiText("кг объёма", "kg volume")}`}</p>
                      </div>
                    </div>
                    ${e1rmBadgeMarkup(exerciseId, sets)}
                    ${sets.length > 1 && !coverage?.legacy ? workingSeriesMarkup(sets, warmups) : ""}
                  </div>
                  <div class="session-sets">
                    ${numberedExerciseSets(sets).map(({set, sequence}) => setRowMarkup(set, false, false, sequence, set.set_id === linkedSetId)).join("")}
                  </div>
                </article>
              `;
            }).join("") || uiText("<div class=\"empty-state\">В этой тренировке нет подходов.</div>", "<div class=\"empty-state\">No sets in this workout.</div>")}
          </div>
          ${returned.length ? `<section class="card fitness-journal-card section" data-fitness-linked>
            <h3>${uiText("Исторические записи", "Historical entries")}</h3>
            <p class="small subtle">${uiText("Связаны с этой тренировкой по исходным отметкам. Время и расчётные рекорды сохранены в прежнем виде.", "Linked to this workout by their original timestamps. Time and calculated records are unchanged.")}</p>
            ${dayOnlyGroups(returned,false).map(group=>`<div><p class="small subtle">${escapeHtml(group.program || uiText("Программа в источнике не указана", "No plan in the source"))}</p>${fitnessRowsMarkup(group.rows,escapeHtml,formatNumber,journalRowTime)}</div>`).join("")}
          </section>` : ""}
        </section>

        <aside class="session-sidebar" aria-label="${uiText("Управление тренировкой", "Manage workout")}">
          <section class="card session-actions">
            <h2>${uiText("Действия", "Actions")}</h2>
            ${!active ? `
              <div class="session-action-buttons">
                <a class="button" href="#/reports/${sessionLink}">${uiText("Отчёт о тренировке", "Workout report")} ${uiIcon("arrow")}</a>
                <button class="button secondary" type="button" data-repeat-session="${escapeHtml(sessionId)}" ${state.currentWorkout ? uiText("disabled title=\"Сначала заверши текущую тренировку\"", "disabled title=\"Finish your current workout first\"") : ""}>${uiText("Повторить тренировку", "Repeat workout")}</button>
              </div>
              ${resumable ? `<div class="session-resume">
                <h3>${uiText("Завершили случайно?", "Finished by mistake?")}</h3>
                <p>${uiText("Подходы сохранятся, время продолжит идти с начала тренировки.", "Your sets will be kept. Timing continues from the original start.")}</p>
                <button class="button secondary" type="button" data-resume-session="${escapeHtml(sessionId)}">${uiText("Продолжить эту тренировку", "Resume this workout")}</button>
              </div>` : ""}
              <details class="session-options">
                <summary>${uiText("Изменить время тренировки", "Edit workout duration")}</summary>
                <form id="session-duration-form">
                  <p>${uiText("Укажи фактическое время в зале.", "Enter your actual time at the gym.")}</p>
                  <div class="form-grid">
                    <div class="field"><label for="session-duration-minutes">${uiText("Минуты", "Minutes")}</label><input class="gym-control" id="session-duration-minutes" name="minutes" type="number" inputmode="numeric" min="0" max="720" step="1" required value="${Math.floor((duration || 0) / 60)}"></div>
                    <div class="field"><label for="session-duration-seconds">${uiText("Секунды", "Seconds")}</label><input class="gym-control" id="session-duration-seconds" name="seconds" type="number" inputmode="numeric" min="0" max="59" step="1" required value="${(duration || 0) % 60}"></div>
                    <div class="field full"><button class="button secondary" type="submit">${uiText("Сохранить время", "Save time")}</button></div>
                  </div>
                </form>
              </details>
            ` : ""}
            <details class="session-options session-delete" ${session.pending_delete ? "open" : ""}>
              <summary>${uiText("Удаление тренировки", "Delete workout")}</summary>
              <p>${uiText("Тренировка и её подходы будут окончательно удалены с сервера и этого устройства.", "The workout and its sets will be permanently deleted from this device and the server.")}</p>
              <button class="button danger" type="button" id="delete-session" ${session.pending_delete ? "disabled" : ""}>
                ${session.pending_delete ? uiText("Проверяем результат удаления", "Checking deletion") : uiText("Удалить тренировку", "Delete workout")}
              </button>
            </details>
          </section>
          ${report?.records.length ? `
            <section class="card session-records"><h2>${uiText("Личные рекорды", "Personal records")}</h2>${recordsMarkup(report)}</section>
          ` : ""}
        </aside>
      </div>
    </section>
  `;
}

function conflictsMarkup() {
  const recovery=(state.recovery || []).filter(row=>!row.archived && (row.resolving || state.syncQueue.some(op=>op.op_id===row.key)));
  const archived = (state.recovery || []).filter(row=>row.deletedWorkout);
  if (!recovery.length && !archived.length) return "";
  const fields = [["weight_input_kg",uiText("Вес", "Weight")],["reps",uiText("Повторы", "Reps")],["comment",uiText("Комментарий", "Comment")],
    ["duration_seconds",uiText("Длительность (с)", "Duration (s)")],["local_date",uiText("Дата", "Date")],["local_start_time",uiText("Начало", "Start")],
    ["exercise_id",uiText("Упражнение", "Exercise")],["value",uiText("Значение", "Value")]];
  const value=(key,val)=>key==="exercise_id"?(uiExercise(exerciseById(val)) || "—"):
    val && typeof val==="object"?(val.title || uiText("Сохранённые настройки/отчёт", "Saved settings or report")):val??"—";
  return `<section id="sync-conflicts">
  ${archived.length ? uiText("<p>Подходы удалённых тренировок и несинхронизированные данные доступны в JSON через кнопку «Скачать резервную копию».</p>", "<p>Download a JSON backup for sets from deleted workouts and unsynced data.</p>") : ""}
  ${recovery.length ? uiText("<h3>Записи требуют решения</h3>", "<h3>Entries need review</h3>") : ""}${recovery.map(row=>{
    const local=row.local.payload;
    const server=row.server || {};
    const changes=fields.filter(([key])=>key in local && JSON.stringify(local[key])!==JSON.stringify(server[key]));
    return `<article class="card recovery-card"><strong>${escapeHtml(row.problem)}</strong>
      <p>${escapeHtml(({set:uiText("Подход", "Set"),session:uiText("Тренировка", "Workout"),setting:uiText("Настройка", "Setup")})[row.local.entity])} · ${escapeHtml(local.local_date || sessionById(local.session_id)?.local_date || "")}</p>
      ${row.deleted?uiText("<p>Запись удалена на сервере.</p>", "<p>This entry has been deleted on the server.</p>"):""}
      ${row.deleted && row.local.entity==="session" ? `<p>${state.currentWorkout?.session_id===row.local.entity_id ? uiText("Если сохранить копию, отсчёт и черновики перейдут в новую тренировку. ", "Saving a copy moves the timer and drafts to a new workout. ") : ""}${uiText("Подходы прежней тренировки будут доступны в экспорте JSON.", "Sets from the previous workout will be available in the JSON export.")}</p>` : ""}
      <dl>${changes.map(([key,label])=>`<dt>${label}</dt><dd>${uiText("На устройстве", "On this device")}: ${escapeHtml(value(key,local[key]))} · ${uiText("Сервер", "Server")}: ${escapeHtml(value(key,server[key]))}</dd>`).join("")}</dl>
      ${row.resolving?uiText("<p>Ждём подтверждения решения</p>", "<p>Awaiting confirmation</p>"):`<div class="button-row"><button class="button secondary" data-resolve-conflict="${escapeHtml(row.key)}">${uiText("Оставить серверную", "Keep server version")}</button>
      <button class="button" data-resolve-conflict="${escapeHtml(row.key)}" data-keep="true">${row.deleted || row.local.phase==="needs_legacy_reconcile" && row.local.entity==="set" && row.server ? uiText("Сохранить как новую", "Save as new") : uiText("Применить мои изменения", "Apply my changes")}</button></div>`}
    </article>`;
  }).join("")}</section>`;
}

function settingsView() {
  const metadata = state.settings.server_metadata || {};
  const baselineIsClean =
    state.sessions.length === CLEAN_BASELINE.sessions &&
    state.sets.length === CLEAN_BASELINE.sets &&
    state.exercises.length === CLEAN_BASELINE.exercises;
  const syncStatus =
    state.syncQueue.length === 0 && apiStatus === "ok"
      ? uiText("все записи сохранены и синхронизированы", "all entries saved and synced")
      : uiText("сохранено на устройстве, ожидает синхронизации", "saved on this device, waiting to sync");
  const lastSync = state.settings.last_sync_at || state.settings.last_server_import_at;
  return `
    <section class="screen settings-screen">
      <header class="section-cover section-masthead cover-settings">
        <p class="eyebrow">${uiText("Под твой ритм", "Your preferences")}</p>
        <h1 class="screen-title">${uiText("Настройки", "Settings")}</h1>
      </header>

      ${appearanceMarkup()}
      <div class="settings-layout">
        <form class="section workout-panel" id="settings-form" aria-labelledby="settings-training-title">
          <h2 id="settings-training-title">${uiText("Таймер и экран", "Timer and display")}</h2>
          <div class="settings-list">
            <div class="field">
              <label for="default-rest">${uiText("Отдых по умолчанию, секунд", "Default rest, seconds")}</label>
              <input class="gym-control" id="default-rest" name="default_rest" type="number" min="1" max="3600" value="${escapeHtml(defaultRestSeconds())}" required />
            </div>
            <label class="toggle-row">
              <span><strong>${uiText("Звук таймера", "Timer sound")}</strong><small>${uiText("Два мягких сигнала · громкость мультимедиа", "Two soft tones · media volume")}</small></span>
              <input type="checkbox" name="timer_sound" ${state.settings.timer_sound_enabled !== false ? "checked" : ""} />
            </label>
            <div class="field">
              <label for="timer-audio-mode">${uiText("Сигнал и музыка", "Sound and music")}</label>
              <div class="settings-select">
                <select class="gym-control" id="timer-audio-mode" name="timer_audio_mode" aria-describedby="timer-audio-help">
                  <option value="transient" ${signalAudioMode(state.settings.timer_audio_mode) === "transient" ? "selected" : ""}>${uiText("Не останавливать музыку", "Keep music playing")}</option>
                  <option value="playback" ${signalAudioMode(state.settings.timer_audio_mode) === "playback" ? "selected" : ""}>${uiText("Сигнал в беззвучном режиме", "Play in silent mode")}</option>
                </select>
              </div>
              <p class="inline-note" id="timer-audio-help">${uiText("На iPhone: чтобы не останавливать музыку, выключи беззвучный режим. Сигнал через беззвучный режим может прервать музыку.", "On iPhone, turn off silent mode to keep your music playing. Playing a tone in silent mode may interrupt music.")}</p>
            </div>
            <label class="toggle-row">
              <span><strong>${uiText("Вибрация", "Vibration")}</strong><small>${"vibrate" in navigator ? uiText("Если разрешена браузером и режимом телефона", "If supported by the browser and device") : uiText("Недоступна в Safari на iPhone", "Unavailable in Safari on iPhone")}</small></span>
              <input type="checkbox" name="timer_vibration" ${state.settings.timer_vibration_enabled !== false ? "checked" : ""} />
            </label>
            <label class="toggle-row">
              <span><strong>${uiText("Не выключать экран", "Keep screen on")}</strong><small>${uiText("Держать экран включённым во время активной тренировки", "Keep the screen awake during workouts")}</small></span>
              <input type="checkbox" name="keep_screen_awake" ${state.settings.keep_screen_awake !== false ? "checked" : ""} />
            </label>
            <div class="settings-actions">
              <button class="button secondary full" type="button" id="test-timer-signal">${uiText("Послушать сигнал", "Play test tone")}</button>
              <button class="button full" type="submit">${uiText("Сохранить настройки", "Save settings")}</button>
            </div>
          </div>
        </form>

        <div class="settings-support">
          <section class="section card">
            <div class="section-heading"><h2>${uiText("Данные на этом устройстве", "Data on this device")}</h2><span class="status-badge">${baselineIsClean ? uiText("исходные данные", "original data") : uiText("есть локальные записи", "local entries")}</span></div>
            <div class="sync-counts">
              <span><strong>${state.sessions.length}</strong> ${workoutNoun(state.sessions.length)}</span>
              <span><strong>${state.sets.length}</strong> ${russianPlural(state.sets.length, uiText("подход", "set"), uiText("подхода", "sets"), uiText("подходов", "sets"))}</span>
              <span><strong>${directoryIndex().entries.length}</strong> ${russianPlural(directoryIndex().entries.length, uiText("упражнение", "exercise"), uiText("упражнения", "exercises"), uiText("упражнений", "exercises"))}</span>
            </div>
            <p id="offline-status">${offlineLabel()}</p><p><strong>${uiText("Очередь синхронизации", "Sync queue")}:</strong> ${state.syncQueue.length}</p>
            <p><strong>${uiText("Статус", "Status")}:</strong> ${escapeHtml(syncStatus)}</p>
            <p class="inline-note">${uiText("Записи доступны на этом устройстве без интернета. При подключении они синхронизируются с сервером.", "Your entries are available offline on this device and will sync when you reconnect.")}</p>
            <div class="button-row">
              <button class="button secondary" type="button" id="sync-now">${uiText("Синхронизировать", "Sync now")}</button>
              <button class="button ghost" type="button" id="export-data">${uiText("Скачать резервную копию", "Download backup")}</button>
              ${apiStatus==="needs_auth" ? uiText("<button class=\"button secondary\" id=\"sign-in-again\">Войти снова</button>", "<button class=\"button secondary\" id=\"sign-in-again\">Sign in again</button>") : ""}
            </div>
            ${conflictsMarkup()}
          </section>

          <details class="section card dev-status settings-details"><summary>${uiText("Сведения и диагностика", "Details and diagnostics")}</summary>
            <dl><div><dt>${uiText("Часовой пояс", "Time zone")}</dt><dd>${escapeHtml(state.settings.timezone || TIMEZONE)}</dd></div><div><dt>${uiText("Единицы", "Units")}</dt><dd>${uiText("Килограммы", "Kilograms")}</dd></div><div><dt>${uiText("Версия данных", "Data version")}</dt><dd>${escapeHtml(metadata.sourceVersion || "—")}</dd></div></dl>

            <dl>
              <div><dt>IndexedDB</dt><dd class="ok">OK</dd></div>
              <div><dt>API</dt><dd class="${apiStatus === "ok" ? "ok" : "warn"}">${apiStatus === "ok" ? "OK" : apiStatus === "unavailable" ? "unavailable" : "checking"}</dd></div>
              <div><dt>${uiText("Синхронизация", "Sync")}</dt><dd class="${state.syncQueue.length ? "warn" : "ok"}">${state.syncQueue.length ? "pending" : "synced"}</dd></div>
              <div><dt>${uiText("Последняя синхронизация", "Last synced")}</dt><dd>${lastSync ? escapeHtml(new Date(lastSync).toLocaleString(uiLocale())) : uiText("ещё не было", "never")}</dd></div>
            </dl>
            <button class="button secondary full" type="button" id="begin-history-restore">${uiText("Подготовить устройство к восстановлению истории", "Prepare this device for history recovery")}</button>
            <p class="inline-note">${uiText("Используйте после согласования восстановления с администратором. История устройства, черновики и очередь сохранятся отдельной копией.", "Use after agreeing on recovery with the administrator. This device’s history, drafts and queue will be kept in a separate copy.")}</p>
            ${state.historyRestoreReceipts.map(row=>`<button class="button ghost full" type="button" data-restore-export="${escapeHtml(row.id)}">${uiText("Скачать копию до восстановления", "Download a copy before recovery")} · ${escapeHtml(new Date(row.at).toLocaleString(uiLocale()))}</button>`).join("")}
          </details>

          <section class="section card danger-zone">
            <h2>${uiText("Данные браузера", "Browser data")}</h2>
            <p>${uiText("История хранится в локальном журнале. Вы можете очистить отдельную копию в этом браузере.", "Your journal stays on this computer. You can clear the copy in this browser.")}</p>
            <button class="button danger full" type="button" id="logout-and-remove-data">${uiText("Очистить копию в браузере", "Clear browser copy")}</button>
          </section>

          <details class="section card settings-details"><summary>${uiText("Звук и экран на iPhone", "Sound and screen on iPhone")}</summary>
            <p>
              ${uiText("По умолчанию сигнал играет поверх музыки. На iPhone для этого нужно выключить", "By default the tone plays over music. On iPhone, turn off")}
              ${uiText("беззвучный режим. Вариант «Сигнал в беззвучном режиме» обходит этот переключатель,", "silent mode for this to work. “Play in silent mode” overrides the switch")}
              ${uiText("но может остановить музыку. Громкость сигнала — громкость мультимедиа.", "but may interrupt your music. Signal volume follows media volume.")}
            </p>
            <p>
              ${uiText("Пока приложение открыто, таймер может удерживать экран включённым. При сворачивании", "The timer can keep the screen awake while Gym is open. If you switch apps")}
              ${uiText("или блокировке iOS может остановить веб-приложение — своевременный сигнал в фоне", "or lock the screen, iOS may suspend Gym. A background alert may")}
              ${uiText("не гарантирован. Пропущенный сигнал остаётся ожидающим и повторяется после возврата", "be delayed. Any missed alert will play when you return")};
              ${uiText("если iOS потребует нажатие, коснись любого элемента тренировки.", "if iOS requires a tap, touch any control on the workout screen.")}
              ${uiText("Для обязательного сигнала в фоне используй системный таймер iPhone.", "For a reliable background alert, use the iPhone system timer.")}
              ${uiText("Интернет для звука не требуется. Вибрация на iPhone недоступна.", "Sound works offline. Vibration is unavailable on iPhone.")}
            </p>
          </details>
        </div>
      </div>
      <p class="gym-version small subtle">${uiText("Версия Gym", "Gym version")} ${VERSION}</p>
    </section>
  `;
}

function notFoundView(message = uiText("Экран не найден", "Page not found")) {
  return `
    <section class="screen">
      <p class="eyebrow">404</p>
      <h1 class="screen-title">${escapeHtml(message)}</h1>
      <div class="button-row"><a class="button" href="#/dashboard">${uiText("На главную", "Home")}</a></div>
    </section>
  `;
}

function wireCommonActions() {
  document.querySelectorAll("[data-edit-training-plan]").forEach(button => {
    button.addEventListener("click", () => showTrainingPlanEditor(
      personalTrainingPlans(state.settings).find(plan => plan.id === button.dataset.editTrainingPlan)
    ));
  });
  document.querySelectorAll("[data-resume-session]").forEach(button => {
    button.addEventListener("click", () => resumeWorkout(button.dataset.resumeSession).catch(handleError));
  });
  document.querySelectorAll("[data-start-template]").forEach((button) => {
    button.addEventListener("click", () => {
      const template = trainingPlans().find(
        (item) => item.id === button.dataset.startTemplate
      );
      if (!template) return;
      if (!template.exercise_ids.every(exerciseById)) {
        showToast(uiText("Синхронизируй каталог перед началом тренировки", "Sync the exercise library before starting a workout"));
        return;
      }
      requestWakeLock({ pendingWorkout: true }).catch(handleError);
      startWorkout([...template.exercise_ids], template).catch(handleError);
    });
  });

  document.querySelector("#rest-preset-form")?.addEventListener("submit",async event=>{
    event.preventDefault();
    const seconds=Number(new FormData(event.currentTarget).get("seconds"));
    const status=document.querySelector("#rest-preset-status");
    try {
      await saveSettingAndQueue("default_rest_seconds",seconds);
      state.settings.default_rest_seconds=seconds;
      const input=document.querySelector("#rest-preset");
      if (input) input.defaultValue=String(seconds);
      document.querySelector("#start-rest-control").dataset.timerPreset=String(seconds);
      updateTimerClock();
      status.textContent=uiText("Время сохранено", "Time saved");
      syncPending();
    } catch (error) {status.textContent=error.message;}
  });

  document.querySelectorAll("[data-timer-preset]").forEach((button) => {
    button.addEventListener("click", () =>
      startRestTimer(Number(button.dataset.timerPreset), "manual")
    );
  });
  document.querySelectorAll("[data-timer-adjust]").forEach((button) => {
    button.addEventListener("click", () => adjustRestTimer(Number(button.dataset.timerAdjust)));
  });
  document.querySelectorAll("[data-timer-stop]").forEach((button) => {
    button.addEventListener("click", () => stopRestTimer().catch(handleError));
  });
  const controls=document.querySelector("#rest-controls");
  controls?.addEventListener("close",()=>controls.querySelector("#rest-preset-form").reset());
  document.querySelectorAll("[data-open-rest-controls]").forEach(button => button.addEventListener("click", () => controls.showModal()));
}

function showTrainingPlanEditor(plan) {
  const dialog = document.createElement("dialog");
  dialog.className = "card plan-editor";
  dialog.setAttribute("aria-labelledby", "plan-editor-title");
  const selected = statisticsExerciseIds(plan?.exercise_ids || []);
  dialog.innerHTML = `
    <form class="plan-editor-form">
      <header class="section-heading"><h2 id="plan-editor-title">${plan ? uiText("Изменить план", "Edit plan") : uiText("Новый план", "New plan")}</h2>
        <button class="button secondary" type="button" data-plan-cancel>${uiText("Отмена", "Cancel")}</button></header>
      <label class="analytics-select">${uiText("Название плана", "Plan name")}<input class="gym-control" name="title" maxlength="100" required autofocus></label>
      <div class="plan-editor-filters">
        <label class="analytics-select">${uiText("Найти упражнение", "Find exercise")}<input class="gym-control" type="search" name="search" autocomplete="off"></label>
        <label class="analytics-select">${uiText("Мышцы", "Muscles")}<select class="gym-control" name="group"><option value="">${uiText("Все группы", "All groups")}</option>${catalogOptions(directoryIndex().groups)}</select></label>
      </div>
      <div class="plan-editor-results" role="region" aria-label="${uiText("Результаты поиска", "Search results")}" tabindex="0"></div>
      <button class="button secondary" type="button" data-plan-more hidden>${uiText("Показать ещё", "Show more")}</button>
      <h3>${uiText("Порядок упражнений", "Exercise order")}</h3>
      <ol class="plan-editor-order"></ol>
      <p class="form-error" role="alert" hidden></p>
      <button class="button full" type="submit">${uiText("Сохранить план", "Save plan")}</button>
    </form>`;
  const form = dialog.querySelector("form");
  form.elements.title.value = plan?.name || "";
  const results = dialog.querySelector(".plan-editor-results");
  const order = dialog.querySelector(".plan-editor-order");
  const more = dialog.querySelector("[data-plan-more]");
  const submit = form.querySelector('[type="submit"]');
  const status = form.querySelector('[role="alert"]');
  let limit = 24;
  const draw = () => {
    const matches = directoryIndex().search(form.elements.search.value, { group: form.elements.group.value });
    const selectedDirectoryIds = new Set(selected.map(exerciseDirectoryId));
    results.innerHTML = matches.slice(0, limit).map(({ exercise, group: muscle }) => `
      <div class="plan-editor-item">
        <span><strong>${escapeHtml(uiExercise(exercise))}</strong><small lang="en" ${inEnglish() ? "hidden" : ""}>${escapeHtml(exercise.exercise_name_en)}</small><small>${escapeHtml(muscle)}</small></span>
        <button class="button secondary" type="button" data-plan-add="${escapeHtml(exercise.exercise_id)}" ${selectedDirectoryIds.has(exercise.exercise_id) ? "disabled" : ""}>${selectedDirectoryIds.has(exercise.exercise_id) ? uiText("В плане", "In plan") : uiText("Добавить", "Add")}</button>
      </div>`).join("") || uiText("<p class=\"small subtle\">Ничего не найдено</p>", "<p class=\"small subtle\">No results</p>");
    more.hidden = matches.length <= limit;
    order.innerHTML = selected.map((id, index) => {
      const label = escapeHtml(uiExercise(exerciseById(id)) || id);
      return `<li class="plan-editor-item"><span><strong>${index + 1}. ${label}</strong></span><span class="plan-order-controls">
        <button class="button secondary" type="button" data-plan-index="${index}" data-plan-action="up" aria-label="${uiText("Поднять", "Move up")}: ${label}" ${index === 0 ? "disabled" : ""}>↑</button>
        <button class="button secondary" type="button" data-plan-index="${index}" data-plan-action="down" aria-label="${uiText("Опустить", "Move down")}: ${label}" ${index === selected.length - 1 ? "disabled" : ""}>↓</button>
        <button class="button secondary" type="button" data-plan-index="${index}" data-plan-action="remove" aria-label="${uiText("Убрать", "Remove")}: ${label}">×</button>
      </span></li>`;
    }).join("");
    submit.disabled = !selected.length;
  };
  const refilter = () => { limit = 24; results.scrollTop = 0; draw(); };
  const cancel = dialog.querySelector("[data-plan-cancel]");
  cancel.addEventListener("click", () => dialog.close());
  dialog.addEventListener("cancel", event => { if (cancel.disabled) event.preventDefault(); });
  dialog.addEventListener("close", () => dialog.remove(), { once: true });
  form.elements.search.addEventListener("input", refilter);
  form.elements.group.addEventListener("change", refilter);
  more.addEventListener("click", () => { limit += 24; draw(); results.querySelectorAll("button")[limit - 24]?.focus(); });
  results.addEventListener("click", event => {
    const button = event.target.closest("[data-plan-add]");
    if (!button || selected.some(id => exerciseDirectoryId(id) === button.dataset.planAdd)) return;
    selected.push(button.dataset.planAdd);
    draw();
    const buttons = [...results.querySelectorAll("button")];
    const index = buttons.findIndex(item => item.dataset.planAdd === button.dataset.planAdd);
    (buttons.slice(index + 1).find(item => !item.disabled) || form.elements.search).focus({preventScroll:true});
  });
  order.addEventListener("click", event => {
    const button = event.target.closest("[data-plan-index]");
    if (!button) return;
    let index = Number(button.dataset.planIndex);
    const action = button.dataset.planAction;
    if (action === "remove") {
      selected.splice(index, 1);
      index = Math.min(index, selected.length - 1);
    } else {
      const next = index + (action === "up" ? -1 : 1);
      if (next < 0 || next >= selected.length) return;
      [selected[index], selected[next]] = [selected[next], selected[index]];
      index = next;
    }
    draw();
    (order.querySelector(`[data-plan-index="${index}"][data-plan-action="${action}"]:enabled`) ||
      order.querySelector(`[data-plan-index="${index}"]:enabled`) || form.elements.search).focus({preventScroll:true});
  });
  form.addEventListener("submit", async event => {
    event.preventDefault();
    if (submit.disabled) return;
    submit.disabled = true;
    cancel.disabled = true;
    status.hidden = true;
    try {
      const value = trainingPlanValue(form.elements.title.value, selected);
      const id = plan?.id || personalPlanId(uuid());
      await saveSettingAndQueue(id, value, plan ? { name: plan.name, exercise_ids: plan.exercise_ids } : undefined);
      await reloadState();
      dashboardTemplateId = id;
      openTrainingPlans.add(id);
      dialog.close();
      render();
      document.querySelector(`[data-edit-training-plan="${CSS.escape(id)}"]`)?.focus();
      syncPending();
      showToast(uiText("План сохранён", "Plan saved"));
    } catch (error) {
      status.textContent = error.message;
      status.hidden = false;
      submit.disabled = false;
      cancel.disabled = false;
    }
  });
  draw();
  document.body.append(dialog);
  dialog.showModal();
}

function wireDashboard() {
  document.querySelector("#dashboard-template")?.addEventListener("change", (event) => {
    dashboardTemplateId = event.target.value;
    render();
  });
  document.querySelector("#install-app")?.addEventListener("click", async () => {
    if (!deferredInstallPrompt) return;
    deferredInstallPrompt.prompt();
    await deferredInstallPrompt.userChoice;
    deferredInstallPrompt = null;
    render();
  });
}

function responsiveChartFont() {
  return { size: Math.max(13, Number(getComputedStyle(document.documentElement).getPropertyValue("--chart-font-size")) || 0) };
}

function renderExerciseAnalyticsChart(exerciseId) {
  const canvas = document.querySelector("#exercise-progress-chart");
  const Chart = window.Chart;
  if (!canvas || !exerciseId) return;
  if (!Chart) { needChart(canvas,()=>renderExerciseAnalyticsChart(exerciseId));return; }

  const { range, series } = exerciseAnalyticsContext(exerciseId);
  const metricProfile = exerciseMetricProfile(exerciseId);
  const e1rmEnabled = metricProfile.e1rmEnabled !== false || series.some(point => point.e1rm !== null);
  const mode = exerciseAnalyticsUi.mode;
  const strengthKey = e1rmEnabled ? "e1rm" : "bestWeight";
  const points =
    mode === "intervals"
      ? series.filter((point) => Number(point.intervalSeconds) > 0)
      : mode === "strength"
        ? series.filter((point) => Number(point[strengthKey]) > 0)
        : series;
  if (!points.length) return;
  const labels = chartSessionLabels(points);

  let chartType = "line";
  let datasets;

  if (mode === "strength") {
    const strengthValues = points.map((point) => Number(point[strengthKey]));
    datasets = [{
      label:e1rmEnabled ? "e1RM" : uiText("Рабочий вес", "Working weight"),data:strengthValues,...factLine(points.length,canvas)
    }];
    if (strengthValues.length > 1) datasets.push(averageLine(strengthValues));
    if (e1rmEnabled) {
      datasets.push({
        get label() { return uiText("Рабочий вес", "Working weight"); },
        data: points.map((point) => Number(point.bestWeight)),
        borderColor: chartColor("#a7a9b0"),
        backgroundColor: "transparent",
        borderWidth: 2,
        order:1,
        pointRadius: 2,
        pointHoverRadius: 5,
        pointBackgroundColor: chartColor("#a7a9b0"),
        tension: 0
      });
    }
  } else if (mode === "volume") {
    chartType = "bar";
    datasets = [
      {
        get label() { return uiText("Объём", "Volume"); },
        data: points.map((point) => Number(point.volume)),
        borderColor: "transparent",
        backgroundColor: chartColor("rgba(255, 181, 71, 0.72)"),
        hoverBackgroundColor: chartColor("#ffb547"),
        borderWidth: 0,
        borderRadius: 7,
        maxBarThickness: 34
      }
    ];
  } else {
    datasets = [
      {
        get label() { return uiText("Медианный интервал", "Median interval"); },
        data: points.map((point) => Number(point.intervalSeconds)),
        borderColor: chartColor("#ffb547"),
        backgroundColor: chartColor("rgba(255, 181, 71, 0.12)"),
        ...chartInk(points.length,canvas.parentElement.clientWidth),
        pointHoverRadius: 6,
        pointBackgroundColor: chartColor("#ffb547"),
        tension: 0,
        fill: true
      }
    ];
  }

  exerciseAnalyticsChart = new Chart(canvas, {
    type: chartType,
    data: calendarChartData(points,datasets),
    options: {
      onResize(chart, {width}) {
        if (chartType === "line" && width) Object.assign(chart.data.datasets[0], chartInk(points.length, width, 4));
      },
      onClick(event, elements) { if (elements.length) location.hash = `#/session/${points[elements[0].index].sessionId}`; },
      animation: points.length > 100 || matchMedia("(prefers-reduced-motion: reduce)").matches ? false : { duration: 160 },
      responsive: true,
      maintainAspectRatio: false,
      interaction: {
        mode: "index",
        axis: "x",
        intersect: false
      },
      plugins: {
        legend: {
          display: mode === "strength",
          align: "start",
          labels: {
            color: chartColor("#a7a9b0"),
            font: responsiveChartFont,
            boxWidth: 18,
            boxHeight: 3,
            usePointStyle: false
          }
        },
        tooltip: {
          backgroundColor: chartColor("#25272c"),
          titleColor: chartColor("#f5f5f7"),
          bodyColor: chartColor("#f5f5f7"),
          borderColor: chartColor("#3b4652"),
          borderWidth: 1,
          padding: 12,
          callbacks: {
            title: items=>labels[items[0]?.dataIndex] || "",
            label(context) {
              if (mode === "intervals") {
                return `${context.dataset.label}: ${formatDuration(context.parsed.y)}`;
              }
              return `${context.dataset.label}: ${formatNumber(context.parsed.y)} ${uiText("кг", "kg")}`;
            },
            afterBody(items) {
              const point = points[items[0]?.dataIndex];
              if (!point) return "";
              if (mode === "intervals") {
                return `${uiText("Точных интервалов", "Exact intervals")}: ${point.intervalCount}`;
              }
              const details = [`${uiText("Подходов", "Sets")}: ${point.setCount}`];
              if (mode === "strength" && e1rmEnabled) details.push(`${uiText("Сохранённый e1RM", "Saved e1RM")}: ${strengthReading(point)}`);
              if (point.bestSet) {
                details.push(
                  `${uiText("Лучший подход", "Best set")}: ${formatNumber(point.bestSet.weight)} ${uiText("кг ×", "kg ×")} ${point.bestSet.reps}`
                );
              }
              return details;
            }
          }
        }
      },
      scales: {
        x: calendarChartAxis(range),
        y: {
          beginAtZero: mode !== "strength",
          grid: { color: chartColor("rgba(43, 52, 62, 0.65)") },
          ticks: {
            color: chartColor("#a7a9b0"),
            font: responsiveChartFont,
            callback(value) {
              return mode === "intervals"
                ? formatDuration(value)
                : `${formatNumber(value)} ${uiText("кг", "kg")}`;
            }
          },
          border: { display: false }
        }
      }
    }
  });
}

function wireExerciseDetail(exerciseId) {
  document.querySelectorAll("[data-exercise-period]").forEach((button) => {
    button.addEventListener("click", () => {
      exerciseAnalyticsUi.period = button.dataset.exercisePeriod;
      render();
    });
  });

  document.querySelectorAll("[data-exercise-mode]").forEach((button) => {
    button.addEventListener("click", () => {
      exerciseAnalyticsUi.mode = button.dataset.exerciseMode;
      render();
    });
  });

  renderExerciseAnalyticsChart(exerciseId);
}

function progressAxisRange({range, metricPoints}) {
  return analyticsUi.fitChart && metricPoints.length > 1
    ? {startDate:metricPoints[0].date, endDate:metricPoints.at(-1).date}
    : range;
}

function renderAnalyticsChart(model) {
  const canvas = document.querySelector("#progress-chart");
  const Chart = window.Chart;
  if (!canvas || !model.exerciseId) return;
  if (!Chart) { needChart(canvas,()=>renderAnalyticsChart(model));return; }

  const {metricKey,metricPoints:points} = model;
  const metric = ANALYTICS_METRICS[metricKey];
  const isCalculated = metricKey === "calculatedE1rm";
  const values = points.map((point) => Number(point[metricKey]));
  if (!values.length) return;
  const labels=chartSessionLabels(points);

  const isLine = metric.chartType === "line";
  const brush = canvas.parentElement.querySelector(".chart-brush");
  const datasets = [{
    label:metric.label,data:values,
    ...(isCalculated ? {...factLine(points.length,canvas,5),showLine:false} :
      isLine ? factLine(points.length,canvas) : {backgroundColor:chartColor("rgba(255, 181, 71, 0.74)"),borderRadius:7,maxBarThickness:42})
  }];
  if (isLine && values.length > 1) datasets.push(averageLine(values));

  const chartData = calendarChartData(points,datasets);
  chartData.datasets[0].data = chartData.datasets[0].data.map((coordinate,index) => {
    const point = points[index];
    let setLabels;
    return {
      ...coordinate, sessionId: point.sessionId, date: point.date, title: labels[index],
      valueLabel: metricKey === "e1rm" ? strengthReading(point) :
        [formatNumber(coordinate.y), metric.unit].filter(Boolean).join(" "),
      get setLabels() {
        return setLabels ??= point.sets.map((set,index) =>
          `№ ${index+1} · ${loadPresentation(set).text} × ${set.reps}`);
      }
    };
  });
  model.sourcePoints=chartData.datasets[0].data;
  const isBar=metric.chartType==="bar";
  if (isBar) {
    const scale=volumeScale(model.sourcePoints,chartAxisDates(progressAxisRange(model)),metricKey,canvas.parentElement.clientWidth-65);
    Object.assign(chartData.datasets[0],{data:scale.data,barThickness:scale.thickness});
    const note=canvas.closest("#progress-chart-card").querySelector("[data-progress-caption]");
    note.textContent=metric.label+" "+scale.label+" · "+(scale.unit==="session"?uiText("столбец открывает тренировку.", "select a bar to open the workout."):uiText("столбец открывает период. Итоги под графиком даны по отдельным тренировкам.", "select a bar to open the period. Totals below are for individual workouts."));
  } else if (isLine && points.some((_,i) => i && chartData.datasets[0].data[i].x - chartData.datasets[0].data[i-1].x > 93*86400000)) {
    for (const dataset of chartData.datasets) dataset.segment={borderColor:ctx=>
      ctx.p1.parsed.x-ctx.p0.parsed.x>93*86400000?"transparent":dataset.borderColor};
  }
  analyticsChart = new Chart(canvas, {
    type: metric.chartType,
    data: chartData,
    options: {
      onResize(chart, {width}) {
        if (!isBar && width) Object.assign(chart.data.datasets[0], chartInk(points.length, width, isCalculated ? 5 : 4));
      },
      ...(brush ? { events: [] } : {}),
      onClick(event, elements) {
        if (!elements.length || brush) return;
        const point=chartData.datasets[0].data[elements[0].index];
        if (point?.interval) openProgressChart(document.querySelector("#open-expanded-progress-chart"),point.interval);
        else if (point?.sessionId) location.hash = `#/session/${encodeURIComponent(point.sessionId)}`;
      },
      animation: points.length > 100 || matchMedia("(prefers-reduced-motion: reduce)").matches ? false : { duration: 160 },
      responsive: true,
      maintainAspectRatio: false,
      interaction: {
        mode: "index",
        axis: "x",
        intersect: isBar
      },
      plugins: {
        legend: {
          display: isLine,
          align: "start",
          labels: {
            color: chartColor("#a7a9b0"),
            font: responsiveChartFont,
            boxWidth: 18,
            boxHeight: 3,
            usePointStyle: false
          }
        },
        tooltip: {
          backgroundColor: chartColor("#25272c"),
          titleColor: chartColor("#f5f5f7"),
          bodyColor: chartColor("#f5f5f7"),
          borderColor: chartColor("#3b4652"),
          borderWidth: 1,
          padding: 12,
          callbacks: {
            title: items=>items[0]?.raw?.title || labels[items[0]?.dataIndex] || "",
            label: item=>isBar?metric.label+" · "+item.raw.valueLabel:item.dataset.label+" · "+item.formattedValue,
            afterBody(items) {
              if (isBar) return "";
              const point = points[items[0]?.dataIndex];
              if (point?.calculation) return `${uiText("В расчёте", "Included")}: ${formatNumber(point.calculation.e1rmLoadKg)} ${uiText("кг ×", "kg ×")} ${point.calculation.reps}`;
              if (!point?.bestSet || metricKey === "setCount") return "";
              const best = `${uiText("Лучший подход", "Best set")}: ${formatNumber(point.bestSet.weight)} ${uiText("кг ×", "kg ×")} ${point.bestSet.reps}`;
              return metricKey === "e1rm" ? [best, `${uiText("Сохранённый e1RM", "Saved e1RM")}: ${strengthReading(point)}`] : best;
            }
          }
        }
      },
      scales: {
        x: calendarChartAxis(progressAxisRange(model)),
        y: {
          beginAtZero: !isLine && !isCalculated,
          grid: { color: chartColor("rgba(43, 52, 62, 0.65)") },
          ticks: {
            color: chartColor("#a7a9b0"),
            font: responsiveChartFont,
            callback(value) {
              return metric.unit ? `${formatNumber(value)} ${metric.unit}` : formatNumber(value);
            }
          },
          border: { display: false }
        }
      }
    }
  });
  if (brush) wireChartSelection(canvas, analyticsChart, brush);
  const expander = document.querySelector("#open-expanded-progress-chart");
  if (expander) expander.disabled = false;
}

function showExpandedFromNavigation() {
  const nav = expandedNavigation;
  if (!nav) return;
  if (nav.invalid) {
    expandedNavigation = null;
    history.replaceState(null, "", "#/progress");
    render();
    document.querySelector("#open-expanded-progress-chart")?.focus({preventScroll:true});
    return;
  }
  openExpandedChart({
    ...nav.options,
    resume: nav.view,
    onClose() {
      if (location.hash === expandedChartRoute) history.back();
    },
    onOpen(sessionId, view) {
      nav.view = view;
      location.hash = `#/session/${encodeURIComponent(sessionId)}/chart`;
    },
  });
}

function openProgressChart(opener,interval) {
  const empty = opener.closest(".analytics-card").querySelector(".empty-state");
  const chart = analyticsChart;
  const inline = chart?.config.options;
  const calculation = analyticsUi.metric === "calculatedE1rm"
    ? calculationEvidence(progressChart.displayedSeries)
    : undefined;
  expandedNavigation = {
    calculationEvidence: calculation,
    scroll: window.scrollY,
    options: {
      exercise: uiExercise(exerciseById(analyticsUi.exerciseId)) || uiText("Динамика упражнения", "Exercise trend"),
      metric: ANALYTICS_METRICS[analyticsUi.metric].label,
      emptyMessage: empty?.querySelector("p")?.textContent ?? empty?.textContent ?? uiText("За выбранный период нет точек.", "No points for this period."),
      chart: chart ? {
        type: chart.config.type,
        metricKey:analyticsUi.metric,
        dataset: {...chart.data.datasets[0],data:progressChart.sourcePoints},
        x: { min: chart.scales.x.min, max: chart.scales.x.max },
        y: { min: chart.scales.y.min, max: chart.scales.y.max },
        axisX: inline.scales.x, axisY: inline.scales.y,
        tooltip: inline.plugins.tooltip,
      } : null,
    },
    view: interval ? {range:{min:interval[0],max:interval[1]},period:null} : null,
  };
  history.pushState(null, "", expandedChartRoute);
  showExpandedFromNavigation();
}

function wireProgressTools() {
  document.querySelector(".analytics-jumps")?.addEventListener("click",event=>{
    const target=document.getElementById(event.target.dataset.jump);
    if (!target) return;
    target.setAttribute("tabindex","-1");
    target.focus({preventScroll:true});
    target.scrollIntoView({block:"start"});
  });
  document.querySelectorAll("[data-comparison]").forEach(button => button.addEventListener("click", () => { comparisonMode = button.dataset.comparison; render(); }));
  document.querySelectorAll("[data-repeat-session]").forEach(button => button.addEventListener("click", () => { if (state.currentWorkout) return; repeatSourceId = button.dataset.repeatSession; location.hash = "#/workout"; }));
  document.querySelector("#repeat-workout-form")?.addEventListener("submit", async event => {
    event.preventDefault();
    const form = event.currentTarget;
    const plan = repeatPlan(form.dataset.source, state.sets, state.exercises);
    const ids = new FormData(form).getAll("exercise").filter(id => plan.exerciseIds.includes(id));
    try { await startWorkout(ids, { id: "free", name: "Повтор тренировки" }, Object.fromEntries(ids.map(id => [id, {notes: "", ...plan.inputs[id]}]))); } catch (error) { handleError(error); }
  });
  const disclosure=document.querySelector(".custom-chart-period");
  disclosure?.addEventListener("toggle",()=>{ if(disclosure.isConnected) analyticsUi.rangeOpen=disclosure.open; });
  const rangeForm=document.querySelector("#analytics-range-form");
  const draft=()=>({startDate:rangeForm.elements.start.value,endDate:rangeForm.elements.end.value});
  rangeForm?.addEventListener("input",()=>{analyticsUi.rangeDraft=draft();});
  rangeForm?.addEventListener("submit",event=>{
    event.preventDefault();
    try {
      analyticsUi.customRange=validateRange(draft(),nowInMoscow().date);
      analyticsUi.chartRange=null;
      analyticsUi.rangeDraft=null;
      analyticsUi.rangeOpen=false;
      chartSelecting=false;
      render();
      document.querySelector("#custom-period-toggle")?.focus({preventScroll:true});
    } catch(error) {handleError(error);}
  });
  document.querySelector("#reset-custom-period")?.addEventListener("click", () => {
    analyticsUi.customRange=null;
    analyticsUi.chartRange=null;
    analyticsUi.rangeDraft=null;
    chartSelecting=false;
    render();
    document.querySelector("#custom-period-toggle")?.focus({preventScroll:true});
  });
  document.querySelector("#report-current-range")?.addEventListener("click", () => { setReportRange(analyticsContext().range); location.hash = "#/reports"; });
  document.querySelectorAll('.progress-insights .insight-list a[href="#/reports"]').forEach(link => link.addEventListener('click', () => setReportRange(analyticsContext().range)));
}

function wireChartSelection(canvas, chart, brush) {
  let drag = null;
  const message = canvas.parentElement.previousElementSibling;
  const plotPosition = event => {
    const bounds = canvas.getBoundingClientRect();
    return {
      x: (event.clientX - bounds.left) * chart.width / bounds.width,
      y: (event.clientY - bounds.top) * chart.height / bounds.height
    };
  };
  const clampX = x => Math.max(chart.chartArea.left, Math.min(chart.chartArea.right, x));
  const clearDrag = event => {
    if (drag?.pointerId !== event.pointerId) return;
    drag = null;
    brush.hidden = true;
  };
  canvas.addEventListener("pointerdown", event => {
    if (event.button !== 0 || !event.isPrimary) return;
    const { x, y } = plotPosition(event);
    const { left, right, top, bottom } = chart.chartArea;
    if (x < left || x > right || y < top || y > bottom) return;
    drag = { pointerId: event.pointerId, startX: x, clientX: event.clientX };
    canvas.setPointerCapture(event.pointerId);
  });
  canvas.addEventListener("pointermove", event => {
    if (drag?.pointerId !== event.pointerId) return;
    const endX = clampX(plotPosition(event).x);
    const { top, bottom } = chart.chartArea;
    brush.style.left = `${canvas.offsetLeft + Math.min(drag.startX, endX)}px`;
    brush.style.top = `${canvas.offsetTop + top}px`;
    brush.style.width = `${Math.abs(endX - drag.startX)}px`;
    brush.style.height = `${bottom - top}px`;
    brush.hidden = false;
  });
  canvas.addEventListener("pointerup", event => {
    if (drag?.pointerId !== event.pointerId) return;
    const axis = chart.scales.x;
    const range = Math.abs(drag.clientX - event.clientX) >= 6
      ? chartSelectionRange(axis.getValueForPixel(drag.startX), axis.getValueForPixel(clampX(plotPosition(event).x)))
      : null;
    clearDrag(event);
    if (!range) {
      message.textContent = uiText("Протяни указатель по графику, чтобы выделить несколько дней.", "Drag across the chart to select several days.");
      return;
    }
    analyticsUi.chartRange = range;
    analyticsUi.rangeDraft = null;
    chartSelecting = false;
    render();
    const resetButton = document.querySelector("#reset-chart-range");
    resetButton.focus({preventScroll:true});
    resetButton.scrollIntoView({block:"nearest",behavior:"instant"});
  });
  canvas.addEventListener("pointercancel", clearDrag);
  canvas.addEventListener("lostpointercapture", clearDrag);
}

function wireActivityMonth() {
  document.querySelector(".activity-month-screen").addEventListener("click", event => {
    const control = event.target.closest("[data-calendar-target]");
    if (!control) return;
    history.replaceState(null, "", calendarHref(control.dataset.calendarTarget));
    render();
    const next = document.getElementById(control.id);
    if (!next || next.disabled) document.getElementById("calendar-heading").focus({preventScroll:true});
  });
}

function wireActivityRhythm() {
  document.querySelector("#activity-rhythm")?.addEventListener("click", event => {
    const day = event.target.closest("[data-activity-day]");
    if (day) {
      activityUi.day = day.dataset.activityDay;
      activityUi.month = activityUi.day.slice(0,7);
      return;
    }
    const year = event.target.closest("[data-activity-year]");
    const month = event.target.closest("[data-activity-month]");
    const overview = event.target.closest("[data-activity-overview]");
    if (!year && !month && !overview) return;
    const precedingYear = activityUi.year;
    if (month) activityUi.month = month.dataset.activityMonth;
    else {
      activityUi.year = year?.dataset.activityYear ?? null;
      activityUi.month = null;
    }
    activityUi.day = null;
    render();
    const target = month ? `[data-activity-month="${activityUi.month}"]` :
      overview ? `[data-activity-year="${precedingYear}"]` : "[data-activity-overview]";
    document.querySelector(target)?.focus({preventScroll:true});
  });
}

function refreshProgressChart({table = true, focusId} = {}) {
  const card = document.querySelector("#progress-chart-card");
  const current = progressChart;
  if (!card || !current || current.source !== state) {
    render();
    if (focusId) document.getElementById(focusId)?.focus({preventScroll:true});
    return;
  }
  const target = focusId || (card.contains(document.activeElement) ? document.activeElement.id : "");
  const scopeChanged = (current.metricKey === "calculatedE1rm") !== (analyticsUi.metric === "calculatedE1rm");
  const context = scopeChanged ? analyticsContext(current.data) : current;
  progressChart = prepareProgressChart(context,current.data,current.scopedSets,current);
  const oldTable = card.parentElement.querySelector(".chart-data");
  if (oldTable) chartTableOpen=oldTable.open;
  analyticsChart?.destroy();
  analyticsChart=null;
  card.innerHTML=progressChartMarkup(progressChart);
  if (table) {
    oldTable?.remove();
    card.insertAdjacentHTML("afterend",progressChartTable(progressChart));
  }
  if (current.exerciseId !== progressChart.exerciseId) {
    const comparison=document.querySelector(".analytics-analysis-rail > .analysis-comparison");
    if (comparison) {
      comparison.outerHTML=sessionComparisonMarkup(progressChart.selectedExercise,progressChart.selectedSeries);
      wireSessionComparison();
    }
  }
  renderAnalyticsChart(progressChart);
  if (target) document.getElementById(target)?.focus({preventScroll:true});
}

function toggleProgressChartFit(button) {
  const chart = progressChart;
  const hadBrush = chartSelecting;
  const couldSelect = canSelectProgressRange(chart,analyticsUi.fitChart);
  analyticsUi.fitChart = !analyticsUi.fitChart;
  chartSelecting = false;
  if (hadBrush || !analyticsChart || analyticsChart.config.type==="bar" || chart.source !== state ||
      couldSelect !== canSelectProgressRange(chart,analyticsUi.fitChart)) {
    refreshProgressChart({table:false});
    return;
  }
  Object.assign(analyticsChart.config.options.scales.x,calendarChartAxis(progressAxisRange(chart)));
  analyticsChart.update("none");
  button.setAttribute("aria-pressed",String(analyticsUi.fitChart));
  button.textContent = analyticsUi.fitChart ? uiText("Весь период", "Full period") : uiText("К точкам", "Data points");
}

function wireProgressChartControls() {
  const column = document.querySelector(".analytics-chart-column");
  column.addEventListener("change", ({target}) => {
    if (target.id === "analytics-metric") {
      analyticsUi.metric = target.value;
    } else if (target.id === "analytics-exercise") {
      analyticsUi.exerciseId = target.value;
      analyticsUi.compare = {};
    } else {
      return;
    }
    chartSelecting = false;
    refreshProgressChart();
  });
  column.addEventListener("click", event => {
    const button = event.target.closest("button");
    switch (button?.id) {
      case "open-expanded-progress-chart":
        openProgressChart(button);
        break;
      case "analytics-empty-action":
        analyticsUi.metric = button.value;
        chartSelecting = false;
        refreshProgressChart({focusId:"analytics-metric"});
        break;
      case "fit-chart-points":
        toggleProgressChartFit(button);
        break;
      case "select-chart-range":
        chartSelecting = !chartSelecting;
        refreshProgressChart({table:false});
        break;
      case "reset-chart-range":
        analyticsUi.chartRange = null;
        analyticsUi.rangeDraft = null;
        chartSelecting = false;
        render();
        (document.querySelector("#select-chart-range") || document.querySelector("#analytics-metric"))?.focus({preventScroll:true});
        break;
      case "analysis-compare-jump": {
        const first = document.querySelector("#comparison-left");
        first?.closest(".analysis-comparison").scrollIntoView();
        first?.focus({preventScroll:true});
        break;
      }
    }
  });
}

function wireHistory() {
  wireActivityRhythm();
  document.querySelectorAll("[data-analytics-period]").forEach((button) => {
    button.addEventListener("click", () => {
      analyticsUi.period = button.dataset.analyticsPeriod;
      analyticsUi.customRange = null;
      analyticsUi.chartRange = null;
      analyticsUi.rangeDraft = null;
      chartSelecting=false;
      render();
    });
  });

  document.querySelector("#analytics-set-scope")?.addEventListener("change", event => {
    analyticsUi.workingOnly = event.currentTarget.value === "working";
    chartSelecting = false;
    render();
  });

  wireProgressChartControls();
  wireSessionComparison();
  renderAnalyticsChart(progressChart);
}

function wireSessionComparison() {
  const left = document.querySelector("#comparison-left");
  const right = document.querySelector("#comparison-right");
  const load = document.querySelector("#comparison-load");
  const refreshPair = () => {
    const comparison=left?.closest(".analysis-comparison");
    if (!comparison || !progressChart || progressChart.source!==state) return render();
    const focus=document.activeElement?.id;
    analyticsUi.comparisonSetsOpen=!!comparison.querySelector("#comparison-source-sets[open]");
    const template=document.createElement("template");
    template.innerHTML=sessionComparisonMarkup(progressChart.selectedExercise,progressChart.selectedSeries,{controls:false});
    const next=template.content.firstElementChild;
    for (const [select,id,other] of [[left,analyticsUi.compare.left,analyticsUi.compare.right],[right,analyticsUi.compare.right,analyticsUi.compare.left]]) {
      const current=select.querySelector("option:disabled");
      if (current) current.disabled=false;
      select.value=id;
      const blocked=select.querySelector(`option[value="${CSS.escape(other)}"]`);
      if (blocked) blocked.disabled=true;
      next.querySelector("#"+select.id).replaceWith(select);
    }
    comparison.replaceWith(next);
    wireSessionComparison();
    if (focus) document.getElementById(focus)?.focus({preventScroll:true});
  };
  const selectPair = () => {
    analyticsUi.compare = {left:left.value, right:right.value};
    refreshPair();
  };
  if(left) left.onchange=selectPair;
  if(right) right.onchange=selectPair;
  load?.addEventListener("change", () => {
    analyticsUi.compare = {left:left.value, right:right.value, weight:Number(load.value)};
    refreshPair();
  });
  document.querySelector("#comparison-swap")?.addEventListener("click", () => {
    analyticsUi.compare = {left:right.value, right:left.value, weight:load ? Number(load.value) : undefined};
    refreshPair();
  });
}

function wireExercises() {
  const input = document.querySelector("#exercise-search");
  const group = document.querySelector("#exercise-group");
  const equipment = document.querySelector("#exercise-equipment");
  const scopes = document.querySelectorAll("[data-exercise-directory]");
  const more = document.querySelector("#more-exercises");
  const recorded = new Set(recordedGroups().keys());
  const personal = new Set([...personalExerciseIds(), ...recorded]);
  const personalIndex = () => {
    // Keep retired aliases only for the exact profiles actually recorded.
    const key = JSON.stringify([[...personal].sort(), [...recorded].sort()]);
    if (personalDirectory?.catalog !== state.exercises || personalDirectory.key !== key) {
      const mine = state.exercises.filter(row => personal.has(row.exercise_id));
      personalDirectory = { catalog:state.exercises, key, index:buildExerciseIndex(mine, { retain:recorded }) };
    }
    return personalDirectory.index;
  };
  input.value = exerciseDirectory.search;
  group.value = exerciseDirectory.group;
  equipment.value = exerciseDirectory.equipment;
  const refresh = () => {
    const showStats = !exerciseDirectory.all;
    const results = (showStats ? personalIndex() : directoryIndex()).search(input.value, {
      group: group.value, equipment: equipment.value,
      include: id => exerciseDirectory.all || personal.has(id)
    });
    for (const scope of scopes) scope.setAttribute("aria-pressed", String((scope.dataset.exerciseDirectory === "all") === exerciseDirectory.all));
    const totals = new Map();
    for (const entry of results) totals.set(entry.group, (totals.get(entry.group) || 0) + 1);
    document.querySelector("#exercise-list").innerHTML = [...groupBy(results.slice(0, exerciseDirectory.limit), entry => entry.group)]
      .map(([name, entries]) => {
        const total = totals.get(name);
        return `<section class="exercise-directory-group" data-catalog-group="${escapeHtml(name)}" data-muscle-color="${muscleGroupColors[name] || "neutral"}">
          <header class="exercise-group-heading">
            <h2>${escapeHtml(uiLabel(name))}</h2>
            <span class="exercise-group-count">${total} ${russianPlural(total, uiText("упражнение", "exercise"), uiText("упражнения", "exercises"), uiText("упражнений", "exercises"))}</span>
          </header>
          <div class="card-list exercise-grid">
            ${entries.map(({ exercise }) => exerciseCardMarkup(exercise, {
              showStats, hasHistory: recorded.has(exercise.exercise_id)
            })).join("")}
          </div>
        </section>`;
      }).join("");
    document.querySelector("#exercise-result-count").textContent = `${uiText("Найдено", "Found")} ${results.length}`;
    document.querySelector("#exercise-search-empty").hidden = results.length > 0;
    more.hidden = results.length <= exerciseDirectory.limit;
    return results;
  };
  const filter = () => {
    Object.assign(exerciseDirectory, { search: input.value, group: group.value, equipment: equipment.value, limit: 36 });
    refresh();
  };
  input.addEventListener("input", filter);
  group.addEventListener("change", filter);
  equipment.addEventListener("change", filter);
  for (const scope of scopes) scope.addEventListener("click", () => {
    exerciseDirectory.all = scope.dataset.exerciseDirectory === "all";
    filter();
  });
  more.addEventListener("click", () => {
    const firstNew = exerciseDirectory.limit;
    exerciseDirectory.limit += 36;
    const next = refresh()[firstNew];
    if (next) document.querySelector(`#exercise-list [href="#/exercise/${CSS.escape(encodeURIComponent(next.exercise.exercise_id))}"]`)?.focus();
  });
  refresh();
}

const nextSessionId = () => `ses_${uuid()}`;
const nextSetId = () => `set_${uuid()}`;

async function startWorkout(selectedExerciseIds, template = null, initialInputs = {}) {
  if (isStartingWorkout || state.currentWorkout) return;
  isStartingWorkout = true;
  selectedExerciseIds = statisticsExerciseIds(selectedExerciseIds);
  try {
    if (!selectedExerciseIds.length) {
      showToast(uiText("Выберите хотя бы одно упражнение", "Select at least one exercise"));
      return;
    }

    const recent = recentWorkoutToResume(state.sessions, resumeWorkoutOptions());
    if (recent && resumableWorkoutFor(recent)) {
      const choice = await chooseWorkoutAction({
        title: uiText("Продолжить прежнюю тренировку?", "Resume the previous workout?"),
        description: `${uiText("Вы недавно завершили тренировку с", "You recently finished a workout that started at")} ${recent.local_start_time.slice(0, 5)}. ${uiText("Можно вернуться к ней или начать отдельное занятие.", "Resume it or start a separate workout.")}`,
        actions: [
          { value: "resume", get label() { return uiText("Продолжить прежнюю", "Resume previous"); }, autofocus: true },
          { value: "new", get label() { return uiText("Начать отдельную", "Start separate workout"); }, secondary: true },
          { value: "cancel", get label() { return uiText("Отмена", "Cancel"); }, secondary: true }
        ]
      });
      if (choice === "resume") return await resumeWorkout(recent.session_id);
      if (choice !== "new") return false;
    }
    if (!state.capability?.uuid_creation) await reloadState();
    if (state.currentWorkout) return false;
    if (!state.capability?.uuid_creation) {
      showToast(uiText("Сначала синхронизируй приложение, чтобы начать тренировку.", "Sync Gym before starting a workout."));
      return false;
    }

    const now = nowInMoscow();
    const session = {
      session_id: nextSessionId(now.date),
      local_date: now.date,
      local_start_time: now.time,
      timezone: TIMEZONE,
      country: COUNTRY,
      source: "gym_pwa_local",
      comment: ""
    };
    const workout = {
      key: "active",
      session_id: session.session_id,
      selected_exercise_ids: selectedExerciseIds,
      active_exercise_id: selectedExerciseIds[0],
      template_id: template?.id || "free",
      template_name: template?.name || "Свободная тренировка",
      started_at: new Date().toISOString(),
      last_inputs: initialInputs,
      exercise_history: {},
      timer: {
        active: false,
        done: false,
        notified: false,
        sound_pending: false,
        endAt: null,
        duration: 0,
        source: "manual"
      }
    };

    dashboardTemplateId = template?.id || "free";
    const from = state.pullVersion;
    const saved = await saveEntityAndQueue("sessions","session",session,{
      start:true, workout, startVersion:state.syncQueue.length ? null : from, checkCapability:true,
      setting:{key:"last_template_id",value:dashboardTemplateId}
    });
    if (!saved) { await reloadState(); render(); return false; }
    if (saved.session && samePullVersion(from,state.pullVersion) && !state.currentWorkout) {
      applyWorkoutSnapshot(saved);
      state.settings.last_template_id = dashboardTemplateId;
    } else await reloadState();
    if (routeParts()[0] === "dashboard" && state.currentWorkout) location.hash = "#/workout";
    else render();
    requestWakeLock().catch(handleError);
    showToast(uiText("Тренировка началась", "Workout started"));
    syncPending();
    return true;
  } finally {
    isStartingWorkout = false;
    if (!state.currentWorkout) await releaseWakeLock();
  }
}

function resumeWorkoutOptions() {
  return {
    today: nowInMoscow().date,
    activeWorkout: state.currentWorkout,
    deletedSessionIds: state.settings.deleted_session_ids || [],
    completedWorkout: state.lastCompletedWorkout
  };
}

function resumableWorkoutFor(session) {
  if (!canResumeWorkout(session, resumeWorkoutOptions())) return null;
  const lastInputs = {};
  for (const set of setsForSession(session.session_id)) {
    lastInputs[set.exercise_id] = {
      weight: set.weight_input_kg, reps: set.reps,
      notes: exerciseNoteFromComment(set.comment), rpe: ""
    };
  }
  return resumedWorkoutState(session, state.sets, {
    ...resumeWorkoutOptions(), lastInputs,
    availableExerciseIds: state.exercises.map(exercise => exercise.exercise_id)
  });
}

async function resumeWorkout(sessionId) {
  if (isResumingWorkout || isFinishingWorkout || state.currentWorkout) return false;
  isResumingWorkout = true;
  try {
    await reloadState();
    const workout = resumableWorkoutFor(sessionById(sessionId));
    if (!workout || !await restoreCompletedWorkout(workout, nowInMoscow().date)) {
      await reloadState();
      render();
      showToast(uiText("Не удалось продолжить: проверьте, нет ли уже активной тренировки", "Could not resume. Check for an active workout."));
      return false;
    }
    await reloadState();
    location.hash = "#/workout";
    render();
    await requestWakeLock();
    showToast(uiText("Продолжаем ту же тренировку. Все подходы сохранены", "Workout resumed. All sets are intact"));
    return true;
  } finally {
    isResumingWorkout = false;
  }
}

function chooseWorkoutAction({ title, description, actions }) {
  if (workoutDecisionDialog) return Promise.resolve("cancel");
  const dialog = document.createElement("dialog");
  dialog.className = "workout-decision-dialog";
  dialog.setAttribute("aria-labelledby", "workout-decision-title");
  dialog.setAttribute("aria-describedby", "workout-decision-description");
  dialog.innerHTML = `<form method="dialog"><h2 id="workout-decision-title">${escapeHtml(title)}</h2><p id="workout-decision-description">${escapeHtml(description)}</p><div class="workout-decision-actions">${actions.map(action => `<button class="button${action.secondary ? " secondary" : ""}" type="submit" value="${escapeHtml(action.value)}" ${action.autofocus ? "autofocus" : ""}>${escapeHtml(action.label)}</button>`).join("")}</div></form>`;
  document.body.append(dialog);
  workoutDecisionDialog = dialog;
  return new Promise(resolve => {
    dialog.addEventListener("close", () => {
      const value = dialog.returnValue || "cancel";
      workoutDecisionDialog = null;
      dialog.remove();
      resolve(value);
    }, { once: true });
    dialog.showModal();
  });
}

async function showExerciseActions() {
  const workout = state.currentWorkout;
  const exercise = exerciseById(workout?.active_exercise_id);
  if (!exercise || isSavingSet || document.querySelector("#exercise-actions-dialog")) return;
  await flushDraft();
  const exerciseId = exercise.exercise_id;
  if (state.currentWorkout?.session_id !== workout.session_id ||
      state.currentWorkout.active_exercise_id !== exerciseId ||
      document.querySelector("#exercise-actions-dialog")) return;
  const key = exerciseSetupKey(exerciseId);
  const note = state.settings[key];
  const group = exerciseCatalogGroup(exerciseId);
  const recorded = setsForSession(workout.session_id).some(set => statisticsExerciseId(set.exercise_id) === statisticsExerciseId(exerciseId));
  const alreadyPlanned = new Set(workout.selected_exercise_ids.map(catalogExerciseId));
  const personal = personalExerciseIds();
  const dialog = document.createElement("dialog");
  dialog.id = "exercise-actions-dialog";
  dialog.className = "card workout-sheet";
  dialog.setAttribute("aria-labelledby", "exercise-actions-title");
  dialog.innerHTML = `
    <div class="section-heading">
      <h2 id="exercise-actions-title">${escapeHtml(uiExercise(exercise))}</h2>
      <button class="button secondary workout-icon-button" type="button" aria-label="${uiText("Закрыть", "Close")}" data-close-workout-dialog autofocus>${uiIcon("close")}</button>
    </div>
    <form class="exercise-setup-form">
      <label class="field" for="exercise-setup-input">
        <span>${uiText("Настройка тренажёра", "Machine setup")}</span>
        <textarea class="gym-control" id="exercise-setup-input" name="setup" rows="2" maxlength="250" placeholder="${uiText("Например: сиденье 6, V-рукоять", "E.g. seat 6, V-handle")}">${escapeHtml(note || "")}</textarea>
      </label>
      <button class="button secondary" type="submit">${uiText("Сохранить настройку", "Save setup")}</button>
    </form>
    <details class="exercise-alternatives">
      <summary>${recorded ? uiText("Добавить аналог", "Add alternative") : uiText("Заменить в этой тренировке", "Replace for this workout")}</summary>
      <p class="small subtle">${recorded ? uiText("Записанные подходы останутся у исходного упражнения.", "Logged sets stay with the original exercise.") : uiText("Замена действует в этой тренировке. Вес берётся из истории выбранного упражнения.", "Only this workout changes. Weight is taken from the chosen exercise’s history.")} ${uiText("Группа", "Group")}: ${escapeHtml(uiLabel(group))}.</p>
      <input class="search" type="search" aria-label="${uiText("Найти аналог упражнения", "Find a similar exercise")}" placeholder="${uiText("Найти по названию", "Search by name")}" autocomplete="off">
      <div class="exercise-alternative-list"></div>
    </details>
    <p class="small" role="status" id="exercise-actions-status"></p>`;
  document.body.append(dialog);
  dialog.addEventListener("close", () => dialog.remove(), { once: true });
  dialog.querySelector("[data-close-workout-dialog]").addEventListener("click", () => dialog.close());
  const status = dialog.querySelector("#exercise-actions-status");
  const form = dialog.querySelector("form");
  const search = dialog.querySelector('input[type="search"]');
  const alternatives = dialog.querySelector(".exercise-alternative-list");
  const candidates = () => {
    const matches = directoryIndex().search(search.value, {group, include: id => !alreadyPlanned.has(id)});
    if (!search.value.trim()) matches.sort((a,b) => Number(personal.has(b.exercise.exercise_id)) - Number(personal.has(a.exercise.exercise_id)));
    alternatives.innerHTML = matches.slice(0,12).map(({exercise: item}) =>
      `<button class="button secondary" type="button" data-replacement="${escapeHtml(item.exercise_id)}"><span>${escapeHtml(uiExercise(item))}</span><span aria-hidden="true">↗</span></button>`
    ).join("") || uiText("<p class=\"small subtle\">В этой группе подходящих упражнений нет.</p>", "<p class=\"small subtle\">No suitable exercises in this group.</p>");
  };
  candidates();
  search.addEventListener("input", candidates);

  let busy = false;
  form.addEventListener("submit", async event => {
    event.preventDefault();
    if (busy) return;
    const button = form.querySelector("button");
    busy = button.disabled = true;
    try {
      const value = form.elements.setup.value.trim();
      await saveSettingAndQueue(key, value);
      await reloadState();
      dialog.close();
      render();
      document.querySelector("#open-exercise-actions")?.focus({preventScroll:true});
      showToast(value ? uiText("Настройка сохранена", "Setup saved") : uiText("Настройка очищена", "Setup cleared"));
      syncPending();
    } catch (error) {
      status.textContent = error.message;
    } finally {
      busy = button.disabled = false;
    }
  });

  alternatives.addEventListener("click", async event => {
    const button = event.target.closest("[data-replacement]");
    if (!button || busy || isSavingSet) return;
    busy = button.disabled = true;
    try {
      const change = await replaceWorkoutExercise(workout.session_id, exerciseId, button.dataset.replacement);
      await reloadState();
      dialog.close();
      render();
      document.querySelector("#open-exercise-actions")?.focus({preventScroll:true});
      showToast(change === "replaced" ? uiText("Упражнение заменено", "Exercise replaced") : change === "added" ? uiText("Аналог добавлен. Записанные подходы сохранены", "Alternative added. Your sets are intact") : uiText("План уже изменился", "The plan has already changed"));
    } catch (error) {
      status.textContent = error.message;
    } finally {
      busy = button.disabled = false;
    }
  });
  dialog.showModal();
}

function wireAdditionalExercisePicker() {
  const panel = document.querySelector(".add-exercise-panel");
  const search = panel?.querySelector("[data-add-search]");
  if (!search) return;
  const group = panel.querySelector("[data-add-group]");
  const count = panel.querySelector("[data-add-count]");
  const results = panel.querySelector("[data-add-results]");
  const more = panel.querySelector("[data-add-more]");
  const workout = state.currentWorkout;
  const selected = new Set(workout.selected_exercise_ids.map(exerciseDirectoryId));
  let limit = 24;
  let adding = false;

  const refresh = () => {
    const matches = directoryIndex().search(search.value, { group: group.value, include: id => !selected.has(id) });
    results.innerHTML = [...groupBy(matches.slice(0, limit), entry => entry.group)].map(([name, entries]) => `
      <section class="add-exercise-group" data-catalog-group="${escapeHtml(name)}">
        <h3>${escapeHtml(uiLabel(name))}</h3>
        ${entries.map(({ exercise }) => `<div class="add-exercise-row">
          <div class="active-exercise-intro">
            ${exerciseMediaMarkup(exercise, true)}
            <div><strong>${escapeHtml(uiExercise(exercise))}</strong><span lang="en" ${inEnglish() ? "hidden" : ""}>${escapeHtml(exercise.exercise_name_en)}</span></div>
          </div>
          <button class="button secondary" type="button" data-add-exercise="${escapeHtml(exercise.exercise_id)}"
            aria-label="${uiText("Добавить", "Add")}: ${escapeHtml(uiExercise(exercise))}">${uiText("Добавить", "Add")}</button>
        </div>`).join("")}
      </section>`).join("") || uiText("<p class=\"empty-state compact\">Ничего не найдено.</p>", "<p class=\"empty-state compact\">No matches.</p>");
    count.textContent = `${uiText("Найдено", "Found")} ${matches.length}`;
    more.hidden = matches.length <= limit;
    return matches;
  };
  const refilter = () => { limit = 24; refresh(); };
  panel.addEventListener("toggle", () => { if (panel.open && !results.hasChildNodes()) refresh(); });
  search.addEventListener("input", refilter);
  group.addEventListener("change", refilter);
  more.addEventListener("click", () => {
    const firstNew = limit;
    limit += 24;
    const next = refresh()[firstNew];
    if (next) results.querySelector(`[data-add-exercise="${CSS.escape(next.exercise.exercise_id)}"]`)?.focus();
  });
  results.addEventListener("click", async event => {
    const button = event.target.closest("[data-add-exercise]");
    if (!button || adding || isSavingSet) return;
    const exerciseId = button.dataset.addExercise;
    adding = button.disabled = true;
    try {
      await flushDraft();
      const current = state.currentWorkout;
      if (current?.session_id !== workout.session_id ||
          current.selected_exercise_ids.some(id => exerciseDirectoryId(id) === exerciseId)) return;
      await updateExistingWorkout({
        ...current, active_exercise_id: exerciseId,
        selected_exercise_ids: [...current.selected_exercise_ids, exerciseId]
      }, ["selected_exercise_ids", "active_exercise_id"]);
      await reloadState();
      render();
    } catch (error) { handleError(error); }
    finally { adding = button.disabled = false; }
  });
}

function wireWorkout() {
  const active = document.querySelector(".active-workout-screen");
  active?.addEventListener("click", event=>{
    const button=event.target.closest("[data-correct-set]");
    if (button) openCorrection(button.dataset.correctSet);
  });
  const recent=active?.querySelector(".recent-set");
  if (recent && lastSavedSet && recent.querySelector("button")) {
    setTimeout(()=>{
      if (!recent.isConnected || recent.contains(document.activeElement)) return;
      recent.outerHTML=recentSetMarkup([]);
    },Math.max(1,lastSavedSet.at+12000-Date.now()));
  }
  document.querySelectorAll("[data-picker-search]").forEach(input => {
    const groups = input.parentElement.querySelectorAll("[data-picker-group]");
    const filter = () => {
      const matching = input.value.trim() ? new Set(directoryIndex().search(input.value).map(entry => entry.exercise.exercise_id)) : null;
      for (const group of groups) {
        let visible = false;
        for (const item of group.querySelectorAll("[data-picker-item]")) {
          const matches = matching ? matching.has(item.dataset.pickerItem) : item.hasAttribute("data-picker-personal");
          item.hidden = !matches && !item.querySelector("input:checked");
          visible ||= !item.hidden;
        }
        group.hidden = !visible;
      }
    };
    input.addEventListener("input", filter);
    input.parentElement.addEventListener("change", filter);
  });
  document.querySelector("#active-exercise")?.addEventListener("change", (event) => {
    chooseWorkoutExercise(event.target.value).catch(handleError);
  });
  const startForm = document.querySelector("#start-workout-form");
  startForm?.addEventListener("submit", (event) => {
    event.preventDefault();
    const exerciseIds = new FormData(startForm).getAll("exercise");
    if (exerciseIds.length) {
      requestWakeLock({ pendingWorkout: true }).catch(handleError);
    }
    startWorkout(exerciseIds).catch(handleError);
  });

  document.querySelector("[data-wake-lock-retry]")?.addEventListener("click", () => {
    requestWakeLock().catch(handleError);
  });

  const plan = document.querySelector(".plan-manager");
  const planEditor = document.querySelector("#edit-active-plan");
  const setPlanEditing = editing => {
    planEditSessionId = editing ? state.currentWorkout.session_id : null;
    plan.toggleAttribute("data-editing", editing);
    planEditor.setAttribute("aria-pressed", String(editing));
    planEditor.textContent = editing ? uiText("Готово", "Done") : uiText("Редактировать", "Edit");
  };
  planEditor?.addEventListener("click", () => setPlanEditing(!plan.hasAttribute("data-editing")));
  plan?.addEventListener("toggle", () => { if (plan.isConnected && !plan.open) setPlanEditing(false); });

  document.querySelectorAll("[data-select-exercise]").forEach((button) => {
    button.addEventListener("click", async () => {
      if (!await chooseWorkoutExercise(button.dataset.selectExercise).catch(handleError)) return;
      if (matchMedia("(max-width: 899px)").matches) {
        const heading = document.querySelector(".workout-exercise-select h2");
        heading?.closest(".workout-exercise-select").scrollIntoView({block:"start"});
        heading?.focus({preventScroll:true});
      }
    });
  });

  wireAdditionalExercisePicker();

  document.querySelectorAll("[data-move-exercise]").forEach((button) => {
    button.addEventListener("click", async () => {
      const exerciseId = button.dataset.moveExercise;
      const direction = Number(button.dataset.direction);
      const index = state.currentWorkout.selected_exercise_ids.indexOf(exerciseId);
      const nextIndex = index + direction;
      if (index < 0 || nextIndex < 0 || nextIndex >= state.currentWorkout.selected_exercise_ids.length) {
        return;
      }
      const order = state.currentWorkout.selected_exercise_ids;
      [order[index], order[nextIndex]] = [order[nextIndex], order[index]];
      await updateExistingWorkout(state.currentWorkout,["selected_exercise_ids"]);
      render();
    });
  });

  document.querySelectorAll("[data-remove-exercise]").forEach((button) => {
    button.addEventListener("click", async () => {
      await flushDraft();
      const exerciseId = button.dataset.removeExercise;
      const order = state.currentWorkout.selected_exercise_ids;
      if (order.length <= 1) return;
      const index = order.indexOf(exerciseId);
      order.splice(index, 1);
      if (state.currentWorkout.active_exercise_id === exerciseId) {
        state.currentWorkout.active_exercise_id = order[Math.min(index, order.length - 1)];
      }
      await updateExistingWorkout(state.currentWorkout,["selected_exercise_ids","active_exercise_id"]);
      render();
    });
  });

  document.querySelectorAll("[data-history-show]").forEach((button) => {
    button.addEventListener("click", () => {
      loadExerciseHistory(button.dataset.historyShow, false).catch(handleError);
    });
  });
  document.querySelectorAll("[data-history-more]").forEach((button) => {
    button.addEventListener("click", () => {
      loadExerciseHistory(button.dataset.historyMore, true).catch(handleError);
    });
  });
  document.querySelectorAll("[data-history-hide]").forEach((button) => {
    button.addEventListener("click", async () => {
      const exerciseId = button.dataset.historyHide;
      state.currentWorkout.exercise_history ||= {};
      state.currentWorkout.exercise_history[exerciseId] ||= {};
      state.currentWorkout.exercise_history[exerciseId].visible = false;
      await updateExistingWorkout(state.currentWorkout,["exercise_history"]);
      render();
    });
  });

  const noteField = document.querySelector("#notes-input");
  const effortField = document.querySelector("#rpe-input");
  const undoNote = document.querySelector("#undo-previous-note");
  const filled = document.querySelector("[data-note-filled]");
  function updateNoteLabel() {
    if (filled) filled.hidden = !(noteField?.value || effortField?.value);
  }
  let replacedNote = null;
  function clearNoteUndo() {
    replacedNote = null;
    if (undoNote) undoNote.hidden = true;
  }
  noteField?.addEventListener("input", () => { clearNoteUndo(); updateNoteLabel(); });
  effortField?.addEventListener("input", updateNoteLabel);
  undoNote?.addEventListener("click", () => {
    if (replacedNote === null) return;
    noteField.value = replacedNote;
    noteField.dispatchEvent(new Event("input", {bubbles:true}));
    noteField.focus({preventScroll:true});
  });
  document.querySelectorAll("[data-copy-weight]").forEach((button) => {
    button.addEventListener("click", () => {
      const weight = document.querySelector("#weight-input");
      const reps = document.querySelector("#reps-input");

      if (weight) {
        const copyWeight = Number(button.dataset.copyWeight);
        weight.value = displayDecimalInput(weightBasis?.value === "total" ? copyWeight * 2 : copyWeight);
      }
      if (reps) reps.value = button.dataset.copyReps;
      // The quick reference is a suggestion, not a copy of the previous effort.
      const note = button.dataset.copyNote;
      if (note && noteField) {
        if (noteField.value !== note) {
          replacedNote = noteField.value || null;
          if (undoNote) undoNote.hidden = replacedNote === null;
          noteField.value = note;
        }
        noteField.closest("details").open = true;
      } else if (button.hasAttribute("data-copy-comment")) {
        clearNoteUndo();
        if (noteField) noteField.value = exerciseNoteFromComment(button.dataset.copyComment);
        if (effortField) effortField.value = displayDecimalInput(rpeFromComment(button.dataset.copyComment));
        if (noteField?.value || effortField?.value) noteField.closest("details").open = true;
      }
      updateNoteLabel();
      weight?.dispatchEvent(new Event("input",{bubbles:true}));
      button.classList.remove("copied");
      window.requestAnimationFrame(() => button.classList.add("copied"));
      window.setTimeout(() => button.classList.remove("copied"), 700);
      document.querySelector("#add-set-form")?.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth" });
      const basis=document.querySelector('label[for="weight-input"]')?.textContent;
      showToast(`${uiText("Подставлено", "Values copied")}: ${weight?.value} ${uiText("кг", "kg")} · ${basis?.replace(uiText(", кг", ", kg"),"")} · ${reps?.value} ${uiText("повторов", "reps")}${note ? uiText(" · комментарий", " · notes") : ""}`);
    });
  });

  document.querySelectorAll("[data-adjust-input]").forEach((button) => {
    button.addEventListener("click", () => {
      const input = document.querySelector(`#${button.dataset.adjustInput}`);
      const minimum = Number(input.min || 0);
      const currentValue = parseDecimalInput(input.value) ?? 0;
      const nextValue = Math.max(minimum, currentValue + Number(button.dataset.delta));
      input.value = displayDecimalInput(Number(nextValue.toPrecision(15)));
      input.dispatchEvent(new Event("input",{bubbles:true}));
    });
  });

  for (const id of ["weight-input", "rpe-input"]) {
    const input = document.getElementById(id);
    input?.addEventListener("input", () => {
      const localized = displayDecimalInput(input.value);
      if (localized === input.value) return;
      const { selectionStart, selectionEnd } = input;
      input.value = localized;
      input.setSelectionRange(selectionStart, selectionEnd);
    });
  }

  const weightInput = document.querySelector("#weight-input");
  const weightBasis = document.querySelector("[data-weight-basis]");
  weightBasis?.addEventListener("change", () => {
    const totalLoad = weightBasis.value === "total";
    const current = parseDecimalInput(weightInput.value);
    if (current !== null && weightBasis.dataset.weightBasis !== weightBasis.value) {
      weightInput.value = displayDecimalInput(totalLoad ? current * 2 : current / 2);
    }
    weightBasis.dataset.weightBasis = weightBasis.value;
    const label = leverWeightLabel(totalLoad);
    weightInput.labels[0].textContent = label;
    const previousWeight = document.querySelector("[data-previous-weight-side]");
    if (previousWeight) {
      const value = totalLoad ? previousWeight.dataset.previousWeightTotal : previousWeight.dataset.previousWeightSide;
      previousWeight.textContent = `${value} ${uiText("кг ×", "kg ×")} ${previousWeight.dataset.previousReps}`;
      document.querySelector("[data-previous-basis]").textContent = label.replace(uiText(", кг", ", kg"), "");
    }
    weightInput.dispatchEvent(new Event("input", { bubbles: true }));
  });
  weightInput?.addEventListener("input", () => {
    const activeExercise = exerciseById(state.currentWorkout.active_exercise_id);
    const note = document.querySelector("#effective-weight-note");
    if (note && activeExercise) {
      const metricProfile = exerciseMetricProfile(activeExercise.exercise_id);
      const parsedWeight = parseDecimalInput(weightInput.value) ?? 0;
      note.textContent = `${uiText("Суммарный вес", "Total weight")}: ${formatNumber(
        effectiveWeight(parsedWeight, weightBasis?.value === "total" ? 1 : metricProfile.displayMultiplier)
      )} ${uiText("кг.", "kg.")}`;
    }
  });

  const setForm = document.querySelector("#add-set-form");
  setForm?.addEventListener("input", event => {
    if (event.target !== weightBasis) scheduleDraft();
  });
  setForm?.addEventListener("focusout",()=>{if(!isSavingSet) flushDraft().catch(handleError);});
  setForm?.querySelector("details")?.addEventListener("toggle",()=>{
    if (draftDirty || workoutDrafts.has(setForm.dataset.draftKey)) scheduleDraft();
  });
  setForm?.addEventListener("invalid", (event) => {
    const details = event.target.closest("details");
    if (details) details.open = true;
    showFormError(event.target.validationMessage,event.target);
  }, true);
  setForm?.addEventListener("submit", (event) => {
    event.preventDefault();
    if (isSavingSet) return;
    isSavingSet = true;
    const button = document.querySelector("#save-set");
    button.disabled = true;
    button.textContent = uiText("Сохраняем…", "Saving…");
    saveSet(setForm).catch(error=>{
      draftDirty=true;
      flushDraft().catch(()=>{});
      const field=/вес|weight/i.test(error.message)?document.querySelector("#weight-input"):
        /тяжесть/i.test(error.message)?document.querySelector("#rpe-input"):null;
      showFormError(error.message,field);
    }).finally(() => {
      isSavingSet = false;
      const current = document.querySelector("#save-set");
      if (current) { current.disabled = false; current.innerHTML = `${uiText("Сохранить подход", "Save set")}${uiIcon("check")}`; }
    });
  });

  const sections = document.querySelector("#workout-sections");
  document.querySelector("#open-workout-sections")?.addEventListener("click", () => sections.showModal());
  sections?.addEventListener("click", event => {
    if (event.target.closest("a,[data-close-workout-dialog],[data-finish-workout]")) sections.close();
  });
  document.querySelectorAll("[data-finish-workout]").forEach(button => button.addEventListener("click", () => {
    if (sections?.open) sections.close();
    finishWorkout().catch(handleError);
  }));
  document.querySelector("#open-exercise-actions")?.addEventListener("click", () => {
    showExerciseActions().catch(handleError);
  });
}

function showFormError(message, field=null) {
  const panel=document.querySelector("#set-form-error");
  if (!panel) return;
  panel.textContent=message || uiText("Подход пока не записан.", "Set not logged yet.");
  panel.hidden=false;
  if (field) {
    field.setAttribute("aria-invalid","true");
    field.setAttribute("aria-describedby","set-form-error");
    field.closest("details")?.setAttribute("open","");
    field.focus({preventScroll:true});
  }
  (field || panel).scrollIntoView({block:"center",behavior:"instant"});
}

function wireSession() {
  document.querySelector("[data-return-to-chart]")?.addEventListener("click", event => {
    event.preventDefault();
    history.back();
  });
  document.querySelector("#session-duration-form")?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const button = form.querySelector("button");
    const [, sessionId] = routeParts();
    const data = new FormData(form);
    const minutes = Number(data.get("minutes"));
    const seconds = Number(data.get("seconds"));
    if (!Number.isInteger(minutes) || !Number.isInteger(seconds) || minutes < 0 || seconds < 0 || seconds > 59 || minutes * 60 + seconds > 12 * 60 * 60) return;
    const session = sessionById(sessionId);
    if (!session || sessionId === state.currentWorkout?.session_id) return;
    button.disabled = true;
    try {
      await saveEntityAndQueue("sessions", "session", { ...session, duration_seconds: minutes * 60 + seconds });
      await reloadState();
      render();
      showToast(uiText("Время тренировки сохранено", "Workout duration saved"));
      syncPending().catch(handleError);
    } catch (error) { button.disabled = false; handleError(error); }
  });
  document.querySelector("#delete-session")?.addEventListener("click", (event) => {
    const [, sessionId] = routeParts();
    const button = event.currentTarget;
    deleteWorkoutSession(sessionId, button).catch((error) => {
      button.disabled = false;
      button.textContent = uiText("Удалить тренировку", "Delete workout");
      handleError(error);
    });
  });
}

async function deleteWorkoutSession(sessionId, button) {
  const session = sessionById(sessionId);
  if (!session) return;
  const summary = sessionSummary(sessionId);
  const confirmed = window.confirm(
    `${uiText("Удалить тренировку", "Delete workout")} ${formatDate(session.local_date)} ${uiText("и", "and")} ${summary.setCount} ${uiText("подходов?", "sets?")}\n\n${uiText("Данные будут удалены с сервера без возможности отмены.", "This data will be permanently deleted from the server.")}`
  );
  if (!confirmed) return;
  if (!navigator.onLine) {
    showToast(uiText("Для окончательного удаления нужно подключение к сети", "Go online to delete permanently"));
    return;
  }
  await requestOnlineDelete("session",session,button);
}

async function requestOnlineDelete(entity,record,button, {silent=false}={}) {
  if (!navigator.onLine) return false;
  await refreshAuthSession();
  if (!navigator.onLine) return false;
  if (button) { button.disabled=true;button.textContent=uiText("Удаляем…", "Deleting…"); }
  const id=entity==="session"?record.session_id:record.set_id;
  const op=await saveEntityAndQueue(entity==="session"?"sessions":"sets",entity,record,{action:"delete"});
  await reloadState();
  render();
  const sent=await syncPending({prepared:op,manual:true});
  await removePrepared(op);
  await reloadState();
  const remains=entity==="session"?sessionById(id):state.sets.find(row=>row.set_id===id);
  if (!remains && entity==="session" && routeParts()[1]===id) location.hash="#/history";
  render();
  if (!silent) showToast(!remains?uiText("Удалено", "Deleted"):remains.pending_delete?uiText("Проверяем результат удаления", "Checking deletion"): uiText("Удаление не подтверждено. Запись сохранена.", "Deletion not confirmed. The entry was kept."));
  return Boolean(sent && !remains);
}

function wireSetDeletion() {
  document.querySelectorAll("[data-delete-set]").forEach((button) => {
    button.addEventListener("click", () => {
      deleteWorkoutSet(button.dataset.deleteSet, button).catch((error) => {
        button.disabled = false;
        button.textContent = uiText("Удалить", "Delete");
        handleError(error);
      });
    });
  });
}

async function deleteWorkoutSet(setId, button) {
  const set = state.sets.find((candidate) => candidate.set_id === setId);
  if (!set) return;
  const exercise = exerciseById(set.exercise_id);
  const confirmed = window.confirm(
    `${uiText("Удалить подход", "Delete set")} ${formatNumber(set.weight_effective_kg)} ${uiText("кг ×", "kg ×")} ${set.reps} (${uiExercise(exercise) || uiText("упражнение", "exercise")})?\n\n${uiText("Подход будет окончательно удалён с сервера.", "This set will be permanently deleted from the server.")}`
  );
  if (!confirmed) return;
  if (!navigator.onLine) {
    showToast(uiText("Для окончательного удаления нужно подключение к сети", "Go online to delete permanently"));
    return;
  }
  await requestOnlineDelete("set",set,button);
}

function historyBefore(item, before, cursor) {
  const key=timeKey(item);
  return compareTime(key,before)<0 && (!cursor || compareTime(key,cursor)<0);
}

function localHistoryPage(exerciseId, beforeSessionId, cursor = null) {
  const before=timeKey(sessionById(beforeSessionId));
  const boundary=cursor?.startsWith("h2_") ? decodeHistoryKey(cursor) : null;
  const groupedSets = groupBy(
    state.sets.filter(
      (set) =>
        statisticsExerciseId(set.exercise_id) === statisticsExerciseId(exerciseId) &&
        sessionById(set.session_id) && historyBefore(sessionById(set.session_id),before,boundary)
    ),
    (set) => set.session_id
  );
  const sessionIds = [...groupedSets.keys()].sort((left, right) =>
    compareSessions(sessionById(right),sessionById(left))
  );
  const visibleSessionId = sessionIds[0];
  if (!visibleSessionId) return { items: [], next_cursor: null };

  const sets = groupedSets.get(visibleSessionId);
  const orderedSets = orderExerciseSets(sets);
  const bestSet =
    orderedSets
      .filter((set) => Number(set.estimated_1rm_kg) > 0)
      .sort(
        (left, right) =>
          Number(right.estimated_1rm_kg) -
            Number(left.estimated_1rm_kg) ||
          Number(right.weight_effective_kg) - Number(left.weight_effective_kg)
      )[0] || null;

  return {
    items: [
      {
        session_id: visibleSessionId,
        date: orderedSets[0].local_date,
        local_start_time: sessionById(visibleSessionId)?.local_start_time || "",
        sets: numberedExerciseSets(sets).map(({set, sequence}) => ({
          ...(sequence === null ? {} : {sequence}),
          set_id: set.set_id,
          set_number: set.set_number,
          weight_input_kg: exerciseInputWeightFor(set, exerciseId),
          weight_kg: set.weight_effective_kg,
          reps: set.reps,
          volume: set.volume_kg,
          estimated_1rm_kg: set.estimated_1rm_kg,
          comment: set.comment || ""
        })),
        best_set: bestSet
          ? {
              set_number: bestSet.set_number,
              weight_kg: bestSet.weight_effective_kg,
              reps: bestSet.reps,
              volume: bestSet.volume_kg,
              estimated_1rm_kg: bestSet.estimated_1rm_kg,
              comment: bestSet.comment || ""
            }
          : null,
        total_volume: sumVolume(sets)
      }
    ],
    next_cursor: sessionIds.length > 1 ? encodeHistoryKey(timeKey(sessionById(visibleSessionId))) : null
  };
}

function cachedHistoryPage(items, beforeSessionId, cursor = null) {
  const boundary=cursor?.startsWith("h2_") ? decodeHistoryKey(cursor) : null;
  const eligible=items.filter(item=>historyBefore(item,timeKey(sessionById(beforeSessionId)),boundary)).sort((a,b)=>compareSessions(b,a));
  return {
    items: eligible.slice(0, 1),
    next_cursor: eligible.length > 1 ? encodeHistoryKey(timeKey(eligible[0])) : null
  };
}

async function loadExerciseHistory(exerciseId, append) {
  const workout = state.currentWorkout;
  if (!workout) return;
  workout.exercise_history ||= {};
  const existing = workout.exercise_history[exerciseId] || {
    visible: true,
    items: [],
    next_cursor: null,
    source: null
  };
  append=Boolean(append && existing.next_cursor?.startsWith("h2_"));
  const cursor = append ? existing.next_cursor : null;
  const localPage = localHistoryPage(exerciseId, workout.session_id, cursor);
  if (localPage.items.length || state.sets.length) {
    const previousItems = append ? existing.items || [] : [];
    workout.exercise_history[exerciseId] = {
      visible: true,
      loading: false,
      items: [...previousItems, ...localPage.items],
      next_cursor: localPage.next_cursor,
      source: "local",
      error: null
    };
    await updateExistingWorkout(workout,["exercise_history"]);
    render();
    return;
  }
  workout.exercise_history[exerciseId] = {
    ...existing,
    visible: true,
    loading: true,
    error: null,
    items: append ? existing.items || [] : []
  };
  await updateExistingWorkout(workout,["exercise_history"]);
  render();

  let page;
  let source = "api";
  try {
    const parameters = new URLSearchParams({
      limit: "1",
      before: encodeHistoryKey(timeKey(sessionById(workout.session_id)))
    });
    if (cursor?.startsWith("h2_")) parameters.set("cursor", cursor);
    const response = await apiFetch(
      `/api/v2/exercises/${encodeURIComponent(exerciseId)}/history?${parameters}`,
      { cache: "no-store" }
    );
    if (!response.ok) throw new Error("History API unavailable");
    page = await response.json();
    if (append && existing.dataset_rev != null && existing.dataset_rev!==page.dataset_rev) {
      return loadExerciseHistory(exerciseId,false);
    }
    apiStatus = "ok";
    await cacheExerciseHistory(exerciseId, page.items || []);
  } catch {
    apiStatus = "unavailable";
    source = "local";
    const cachedItems = await getCachedExerciseHistory(exerciseId);
    page = cachedItems.length
      ? cachedHistoryPage(cachedItems, workout.session_id, cursor)
      : localHistoryPage(exerciseId, workout.session_id, cursor);
  }

  const previousItems = append ? existing.items || [] : [];
  const mergedItems = [...previousItems, ...(page.items || [])].filter(
    (item, index, items) =>
      items.findIndex((candidate) => candidate.session_id === item.session_id) === index
  );
  workout.exercise_history[exerciseId] = {
    visible: true,
    loading: false,
    items: mergedItems,
    next_cursor: page.next_cursor || null,
    source,
    dataset_rev:page?.dataset_rev,
    error:
      !mergedItems.length && source === "local" && state.sets.length === 0
        ? "unavailable"
        : null
  };
  await updateExistingWorkout(workout,["exercise_history"]);
  render();
}

function openCorrection(id) {
  const original=state.sets.find(row=>row.set_id===id);
  if (!canCorrect(original) || isSavingSet || document.getElementById("correct-set")) return;
  const exerciseId=original.exercise_id;
  const profile=exerciseMetricProfile(exerciseId);
  const mode=EXERCISES_WITH_LOAD_MODES.has(exerciseId) && document.querySelector('[name="weight-basis"]')?.value==="total";
  const label=mode ? leverWeightLabel(true) : uiLabel(exerciseConfig(exerciseId).weight_input_label) ||
    (exerciseId==="ex_dumbbell_hammer_curl"?uiText("Вес гантели, кг", "Per dumbbell, kg"):profile.displayMultiplier===2?uiText("Вес на сторону, кг", "Per side, kg"):uiText("Вес, кг", "Weight, kg"));
  const dialog=document.createElement("dialog");
  dialog.id="correct-set";
  dialog.className="card correction";
  dialog.setAttribute("aria-labelledby","correct-title");
  dialog.innerHTML=`<form>
    <h2 id="correct-title">${uiText("Исправить подход", "Edit set")} ${escapeHtml(original.set_number)}</h2>
    <p class="small subtle">${escapeHtml(uiExercise(exerciseById(exerciseId)))} · ${escapeHtml(original.local_time)}</p>
    <div class="correction-inputs">
      <label>${escapeHtml(uiLabel(label))}<input name="weight" inputmode="decimal" class="gym-control" required autofocus></label>
      <label>${uiText("Повторы", "Reps")}<input name="reps" inputmode="numeric" class="gym-control" type="number" min="1" max="999" step="1" required></label>
    </div>
    <label>${uiText("Комментарий", "Comment")}<textarea name="notes" rows="2"></textarea></label>
    <label>${uiText("Тяжесть от 1 до 10 · RPE", "Effort from 1 to 10 · RPE")}<input name="rpe" class="gym-control" inputmode="decimal" placeholder="${uiText("Необязательно", "Optional")}"></label>
    <p class="small subtle">${uiText("Номер подхода, время и таймер отдыха сохранятся.", "Set number, timestamp and rest timer will be kept.")}</p>
    <p role="alert" class="form-error" hidden></p>
    <div class="button-row"><button type="button" class="button secondary">${uiText("Отмена", "Cancel")}</button><button type="submit" class="button">${uiText("Сохранить", "Save")}</button></div>
  </form>`;
  const form=dialog.querySelector("form"), fields=form.elements;
  const alert=dialog.querySelector('[role="alert"]');
  fields.weight.value=displayDecimalInput(original.weight_input_kg*(mode?2:1));
  fields.reps.value=original.reps;
  fields.notes.value=exerciseNoteFromComment(original.comment);
  fields.rpe.value=displayDecimalInput(rpeFromComment(original.comment));
  const leave=()=>dialog.close();
  dialog.querySelector('button[type="button"]').onclick=leave;
  dialog.addEventListener("close",()=>{window.removeEventListener("hashchange",leave);dialog.remove();},{once:true});
  window.addEventListener("hashchange",leave);
  dialog.addEventListener("cancel",e=>{if(form.ariaBusy==="true")e.preventDefault();});
  form.onsubmit=async e=>{
    e.preventDefault();
    if (form.ariaBusy==="true") return;
    form.ariaBusy="true";
    for (const button of form.querySelectorAll("button")) button.disabled=true;
    try {
      const raw=parseDecimalInput(fields.weight.value);
      const reps=Number(fields.reps.value);
      const notes=fields.notes.value.trim();
      const rpe=parseDecimalInput(fields.rpe.value);
      if (raw===null || !Number.isInteger(reps) || reps<1 || reps>999) throw Error(uiText("Проверь вес и повторы.", "Check weight and reps."));
      if (fields.rpe.value.trim() && (rpe===null || rpe<1 || rpe>10 || !Number.isInteger(rpe*2))) throw Error(uiText("Тяжесть от 1 до 10 с шагом 0,5.", "Effort must be between 1 and 10, in increments of 0.5."));
      const weight=mode?raw/2:raw;
      const metrics=calculateSetMetrics(weight,reps,profile);
      if (![metrics.weightEffectiveKg,metrics.volumeKg,metrics.estimated1rmKg??0].every(Number.isFinite)) throw Error(uiText("Проверь вес.", "Check the weight."));
      const corrected={...original,comment:combineSetComment(rpe===null?"":displayDecimalInput(rpe),notes)};
      if (weight!==original.weight_input_kg || reps!==original.reps) {
        Object.assign(corrected,{weight_input_kg:weight,weight_effective_kg:metrics.weightEffectiveKg,reps,
          volume_kg:metrics.volumeKg,estimated_1rm_kg:metrics.estimated1rmKg});
      }
      if (canonicalJson(corrected)===canonicalJson(original)) return leave();
      await flushDraft();
      const saved=await saveEntityAndQueue("sets","set",corrected,{
        correction:original,inputs:{weight,reps,notes,...(mode?{weightBasis:"total"}:{})}
      });
      applyWorkoutSnapshot(saved);
      lastSavedSet={setId:id,number:corrected.set_number,exerciseId,sessionId:corrected.session_id,at:Date.now()};
      leave();
      render();
      if (navigator.onLine) syncPending();
    } catch (error) {
      alert.textContent=error.message;
      alert.hidden=false;
    } finally {
      form.ariaBusy="false";
      for (const button of form.querySelectorAll("button")) button.disabled=false;
    }
  };
  document.body.append(dialog);
  dialog.showModal();
  fields.weight.select();
}

async function saveSet(form) {
  const formData = new FormData(form);
  const exercise = exerciseById(state.currentWorkout.active_exercise_id);
  const session = sessionById(state.currentWorkout.session_id);
  if (!state.capability?.uuid_creation) throw new Error(uiText("Для новой записи сначала нужна синхронизация.", "Sync first to log a new entry."));
  const enteredWeight = parseDecimalInput(formData.get("weight"));
  const totalLoad = EXERCISES_WITH_LOAD_MODES.has(exercise.exercise_id) && formData.get("weight-basis") === "total";
  const reps = Number(formData.get("reps"));
  if (enteredWeight === null || enteredWeight < 0) {
    throw new Error(uiText("Введите вес числом, например 27,2 или 27.2", "Enter weight as a number, e.g. 27.2 or 27,2"));
  }
  const inputWeight = totalLoad ? enteredWeight / 2 : enteredWeight;
  const metrics = calculateSetMetrics(
    inputWeight,
    reps,
    exerciseMetricProfile(exercise.exercise_id)
  );
  const currentSets = setsForSession(session.session_id);
  const setNumber =
    Math.max(
      0,
      ...currentSets
        .filter((set) => set.exercise_id === exercise.exercise_id)
        .map((set) => Number(set.set_number) || 0)
    ) + 1;
  const now = nowInMoscow();
  const notes = String(formData.get("notes") || "").trim();
  const rpe = String(formData.get("rpe") || "").trim();
  const rpeValue = parseDecimalInput(rpe);
  if (rpe && (rpeValue === null || rpeValue < 1 || rpeValue > 10 || !Number.isInteger(rpeValue * 2))) {
    throw new Error(uiText("Введи тяжесть от 1 до 10 с шагом 0,5", "Enter effort from 1 to 10 in steps of 0.5"));
  }
  const comment = combineSetComment(rpeValue === null ? "" : displayDecimalInput(rpeValue), notes);
  const set = {
    set_id: nextSetId(session.session_id),
    session_id: session.session_id,
    local_date: now.date,
    local_time: now.time,
    local_datetime: now.datetime,
    recorded_at_utc: now.utc,
    timezone: TIMEZONE,
    exercise_id: exercise.exercise_id,
    set_number: setNumber,
    weight_input_kg: inputWeight,
    weight_effective_kg: metrics.weightEffectiveKg,
    reps,
    volume_kg: metrics.volumeKg,
    estimated_1rm_kg: metrics.estimated1rmKg,
    comment
  };

  const workout = structuredClone(state.currentWorkout);
  workout.last_inputs ||= {};
  workout.last_inputs[exercise.exercise_id] = {
    weight: inputWeight, reps, notes, ...(totalLoad ? { weightBasis: "total" } : {})
  };
  const seconds = Math.max(1,defaultRestSeconds());
  workout.timer={active:true,done:false,notified:false,sound_pending:false,duration:seconds,endAt:Date.now()+seconds*1000,source:"auto"};
  await flushDraft();
  const saved=await saveEntityAndQueue("sets","set",set,{workout,draftKey:form.dataset.draftKey,expectedSet:true});
  draftDirty=false;
  workoutDrafts.delete(form.dataset.draftKey);
  form.dataset.skipDraft = "true";
  lastSavedSet = { setId:set.set_id, number:setNumber, exerciseId:exercise.exercise_id, sessionId:session.session_id, at:Date.now() };
  if (form.contains(document.activeElement)) document.activeElement.blur();
  applyWorkoutSnapshot(saved);
  render();
  unlockAudio().catch(()=>{});
  requestWakeLock().catch(()=>{});
  if (navigator.onLine) syncPending();
}

async function finishWorkout({ automatic = false, durationSecondsOverride = null } = {}) {
  if (!state.currentWorkout || isFinishingWorkout || isResumingWorkout) return;
  if (isSavingSet) { showToast(uiText("Дождитесь сохранения подхода", "Wait for the set to save")); return; }
  isFinishingWorkout = true;
  const expectedSessionId = state.currentWorkout.session_id;
  try {
    if (!automatic) {
      const count = setsForSession(expectedSessionId).length;
      const choice = await chooseWorkoutAction({
        title: uiText("Завершить тренировку?", "Finish workout?"),
        description: `${count} ${russianPlural(count, uiText("подход", "set"), uiText("подхода", "sets"), uiText("подходов", "sets"))} · ${formatWorkoutElapsed(workoutElapsedSeconds())}. ${uiText("После завершения сегодняшнюю тренировку можно будет продолжить.", "You can resume today’s workout after finishing.")}`,
        actions: [
          { value: "cancel", get label() { return uiText("Продолжить тренировку", "Keep training"); }, secondary: true, autofocus: true },
          { value: "finish", get label() { return uiText("Завершить", "Finish"); } }
        ]
      });
      if (choice !== "finish") return;
    }
    await reloadState();
    if (state.currentWorkout?.session_id !== expectedSessionId) return;
    const workout = state.currentWorkout;
    const sessionId = workout.session_id;
    const session = sessionById(sessionId);
    const completion = workoutCompletionDuration(workout, state.sets);
    const fallbackDuration = sessionDuration(session, setsForSession(sessionId)).seconds;
    const durationSeconds = Number.isFinite(durationSecondsOverride)
      ? durationSecondsOverride
      : Number.isFinite(completion.durationSeconds)
        ? completion.durationSeconds
        : fallbackDuration;
    const saved = await completeWorkoutAndQueue(sessionId, durationSeconds, { automatic });
    if (!saved) { await reloadState(); render(); return; }
    await reloadState();
    await releaseWakeLock();
    location.hash = `#/session/${encodeURIComponent(sessionId)}`;
    render();
    showToast(
      automatic
        ? uiText("Тренировка автоматически завершена: последний подход + 5 минут", "Workout closed automatically 5 minutes after the last set")
        : completion.adjusted
          ? `${uiText("Сохранено", "Saved")} ${formatTimeSpent(durationSeconds)} — ${uiText("простой после последнего подхода исключён", "idle time after the last set was excluded")}`
          : uiText("Тренировка завершена", "Workout complete")
    );
    syncPending().catch(handleError);
  } finally {
    isFinishingWorkout = false;
  }
}

async function discardStaleEmptyWorkout(workout) {
  const session=sessionById(workout.session_id);
  if (!navigator.onLine || !session || state.syncQueue.some(row=>row.action==="delete" && row.entity_id===workout.session_id)) return false;
  if (!await requestOnlineDelete("session",session,null,{silent:true})) return false;
  await releaseWakeLock();
  location.hash="#/dashboard";
  render();
  showToast(uiText("Пустая забытая тренировка автоматически отменена", "Empty workout closed automatically"));
  return true;
}

async function resolveStaleWorkout() {
  if (historyRestorePending || staleWorkoutCheckRunning || !state.currentWorkout) return false;
  const resolution = staleWorkoutResolution(state.currentWorkout, state.sets);
  if (!resolution) return false;

  staleWorkoutCheckRunning = true;
  try {
    if (resolution.action === "discard") {
      return await discardStaleEmptyWorkout(state.currentWorkout);
    }
    await finishWorkout({
      automatic: true,
      durationSecondsOverride: resolution.durationSeconds
    });
    return true;
  } finally {
    staleWorkoutCheckRunning = false;
  }
}

async function startRestTimer(seconds, source = "manual") {
  if (!state.currentWorkout || !Number.isFinite(seconds) || seconds <= 0) return;
  unlockAudio().catch(()=>{});
  requestWakeLock().catch(()=>{});
  state.currentWorkout.timer = {
    active: true,
    done: false,
    notified: false,
    sound_pending: false,
    duration: seconds,
    endAt: Date.now() + seconds * 1000,
    source
  };
  await updateExistingWorkout(state.currentWorkout,["timer"]);
  updateTimerClock();
}

async function adjustRestTimer(delta) {
  if (!state.currentWorkout) return;
  const current = state.currentWorkout.timer?.active ? timerRemainingSeconds() : defaultRestSeconds();
  const next = Math.max(0, current + delta);
  if (next === 0) {
    await stopRestTimer();
    return;
  }
  await startRestTimer(next, state.currentWorkout.timer?.source || "manual");
}

async function stopRestTimer() {
  if (!state.currentWorkout) return;
  state.currentWorkout.timer = {
    active: false,
    done: false,
    notified: false,
    sound_pending: false,
    duration: 0,
    endAt: null,
    source: "manual"
  };
  await updateExistingWorkout(state.currentWorkout,["timer"]);
  updateTimerClock();
}

function ensureAudioContext() {
  const AudioContextConstructor = window.AudioContext || window.webkitAudioContext;
  if (!AudioContextConstructor) {
    audioStatus = "unavailable";
    updateAudioStatus();
    return null;
  }
  if (!audioContext || audioContext.state === "closed") {
    audioContext = new AudioContextConstructor();
  }
  return audioContext;
}

function primeAudioContext(context) {
  const source = context.createBufferSource();
  source.buffer = context.createBuffer(1, 1, Math.max(8000, context.sampleRate || 8000));
  const gain = context.createGain();
  gain.gain.value = 0;
  source.connect(gain).connect(context.destination);
  source.onended = () => { source.disconnect(); gain.disconnect(); };
  source.start(0);
}

function settleAudioOperation(operation, timeoutMs = 900) {
  return new Promise((resolve) => {
    let finished = false;
    const finish = (result) => {
      if (finished) return;
      finished = true;
      window.clearTimeout(timeout);
      resolve(result);
    };
    const timeout = window.setTimeout(() => finish(false), timeoutMs);
    Promise.resolve(operation).then(() => finish(true), () => finish(false));
  });
}

async function resumeAudioContext(context) {
  if (context.state !== "running") {
    const resumed = await settleAudioOperation(context.resume());
    if (!resumed || context.state !== "running") return false;
  }
  primeAudioContext(context);
  return true;
}

async function recoverAudioAutomatically() {
  if (state.settings.timer_sound_enabled === false) {
    audioStatus = "disabled";
    updateAudioStatus();
    return false;
  }
  if (!audioContext || !audioGestureArmed) {
    audioStatus = "automatic";
    updateAudioStatus();
    return false;
  }

  if (timerSignalInFlight) await timerSignalInFlight;
  audioStatus = "recovering";
  updateAudioStatus();
  let context = audioContext;

  try {
    // WebKit can report a running context that is silent after foregrounding.
    // A programmatic suspend/resume cycle restores it on affected iOS versions.
    if (context.state === "running") {
      await settleAudioOperation(context.suspend(), 600);
    }
    if (await resumeAudioContext(context)) {
      audioStatus = "ready";
      updateAudioStatus();
      await playPendingTimerSignal();
      return true;
    }
  } catch {
    // Try a fresh context before falling back to the next ordinary gesture.
  }

  try {
    settleAudioOperation(context.close(), 300).catch(() => {});
    audioContext = null;
    context = ensureAudioContext();
    if (context && (await resumeAudioContext(context))) {
      audioStatus = "ready";
      updateAudioStatus();
      await playPendingTimerSignal();
      return true;
    }
  } catch {
    // iOS may require the next normal interaction with the workout screen.
  }

  audioStatus = "needs_interaction";
  updateAudioStatus();
  return false;
}

function armAudioFromGesture() {
  if (
    state.settings.timer_sound_enabled === false &&
    !state.currentWorkout?.timer?.sound_pending
  ) {
    return;
  }
  audioGestureArmed = true;
  if (timerSignalInFlight) return;
  try {
    const context = ensureAudioContext();
    if (!context) return;
    resumeAudioContext(context)
      .then(async (ready) => {
        audioStatus = ready ? "ready" : "needs_interaction";
        updateAudioStatus();
        if (audioStatus === "ready") await playPendingTimerSignal();
      })
      .catch(() => {
        audioStatus = "needs_interaction";
        updateAudioStatus();
      });
  } catch {
    audioStatus = "needs_interaction";
    updateAudioStatus();
  }
}

async function unlockAudio() {
  try {
    const context = ensureAudioContext();
    if (!context) return null;
    const ready = await resumeAudioContext(context);
    audioStatus = ready ? "ready" : "needs_interaction";
    updateAudioStatus();
    return ready ? context : null;
  } catch {
    audioStatus = "needs_interaction";
    updateAudioStatus();
    return null;
  }
}

async function playTimerSignal(force = false, mode = state.settings.timer_audio_mode) {
  if (timerSignalInFlight) return timerSignalInFlight;
  if (force) audioGestureArmed = true;
  const shouldPlaySound = force || state.settings.timer_sound_enabled !== false;
  timerSignalInFlight = (async () => {
    try {
      if (state.settings.timer_vibration_enabled !== false) navigator.vibrate?.([220, 90, 220, 90, 320]);
    } catch { /* Vibration support is independent from audio playback. */ }
    if (!shouldPlaySound) return true;
    if (!audioGestureArmed) return false;
    const releaseSession = acquireSignalSession(mode);
    let context;
    try {
      context = await unlockAudio();
      const played = await playTwoToneSignal(context);
      if (!played) { audioStatus = "needs_interaction"; updateAudioStatus(); }
      return played;
    } catch {
      return false;
    } finally {
      try {
        if (context?.state === "running") await settleAudioOperation(context.suspend(), 300);
      } catch {
        // Releasing the requested session must still happen after interruption.
      } finally {
        releaseSession();
      }
    }
  })();
  try { return await timerSignalInFlight; }
  finally { timerSignalInFlight = null; }
}

async function playPendingTimerSignal() {
  const timer = state.currentWorkout?.timer;
  if (!timer?.sound_pending) return false;
  const sessionId = state.currentWorkout.session_id;
  const soundPlayed = await playTimerSignal();
  if (!soundPlayed || state.currentWorkout?.session_id !== sessionId || state.currentWorkout.timer?.endAt !== timer.endAt) return false;
  state.currentWorkout.timer.sound_pending = false;
  await updateExistingWorkout(state.currentWorkout,["timer"]);
  return true;
}

async function completeTimer() {
  const timer = state.currentWorkout?.timer;
  if (!timer?.active || timer.notified) return;
  const sessionId = state.currentWorkout.session_id;
  state.currentWorkout.timer = completedTimerState(
    timer,
    state.settings.timer_sound_enabled !== false
  );
  if (!await updateExistingWorkout(state.currentWorkout,["timer"])) return;
  document.querySelector(".timer-panel")?.classList.add("done");
  const soundPlayed = await playTimerSignal();
  if (state.currentWorkout?.session_id === sessionId && state.currentWorkout.timer?.endAt === timer.endAt) {
    state.currentWorkout.timer = timerStateAfterSignal(
      state.currentWorkout.timer,
      soundPlayed
    );
    await updateExistingWorkout(state.currentWorkout,["timer"]);
  }
  updateTimerClock();
  showToast(uiText("Отдых закончен", "Rest complete"));
}

function updateTimerClock() {
  const clock = document.querySelector("#timer-clock");
  const elapsed = document.querySelector("#workout-elapsed");
  if (!state.currentWorkout) return;
  const timer = state.currentWorkout.timer || {};
  const remaining = timerRemainingSeconds();
  const seconds = timer.active ? remaining : timer.done ? 0 : defaultRestSeconds();
  const write=(node,value)=>{if(node && node.textContent!==value) node.textContent=value;};
  write(clock,formatTimer(seconds));
  write(elapsed,formatWorkoutElapsed(workoutElapsedSeconds()));
  write(document.querySelector("#rest-clock-label"),timer.active?uiText("Отдых", "Rest"):timer.done?uiText("Отдых закончен", "Rest complete"):uiText("Пресет отдыха", "Rest preset"));
  const start = document.querySelector("#start-rest-control");
  write(start,timer.active?uiText("Заново", "Restart"):uiText("Начать", "Start"));
  for (const stop of document.querySelectorAll("[data-timer-stop]")) {
    if (stop.hidden === !timer.active) continue;
    if (!timer.active && stop === document.activeElement) {
      const next = stop.closest("dialog") ? start : document.querySelector("#rest-clock-trigger");
      next?.focus();
    }
    stop.hidden = !timer.active;
  }
  const clocks=document.querySelector(".workout-clocks");
  clocks?.classList.toggle("resting",Boolean(timer.active));
  clocks?.classList.toggle("done",Boolean(timer.done));
  if (timer.active && remaining <= 0) {
    completeTimer().catch(handleError);
  }
}

function wireSettings() {
  wireAppearance(render);
  document.querySelector("#sign-in-again")?.addEventListener("click", async ()=>{
    try {await flushDraft();redirectToLogin();} catch {showToast(uiText("Не удалось сохранить черновик. Повтори попытку.", "Could not save your draft. Try again."));}
  });
  document.querySelectorAll("[data-resolve-conflict]").forEach(button=>button.addEventListener("click",async()=>{
    const keep=button.dataset.keep==="true";
    if (!window.confirm(keep ? uiText("Применить эту локальную версию? Если версия удалена, будет создана новая запись.", "Apply the local version? A deleted entry will be recreated.") :
      uiText("Оставить серверную версию? Локальная правка этой записи будет отброшена.", "Keep the server version? This will discard your local change."))) return;
    try {
      const op=await resolveConflict(button.dataset.resolveConflict,keep);
      if (op) {
        workoutDrafts.clear();
        for (const row of await getAll("workout_drafts")) workoutDrafts.set(row.key,row.value);
      }
      await reloadState();
      render();
      syncPending({prepared:typeof op==="string"?op:null,manual:true});
    } catch (error) {handleError(error);}
  }));
  const form = document.querySelector("#settings-form");
  form?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const formData = new FormData(form);
    const value = Number(formData.get("default_rest"));
    const soundEnabled = formData.has("timer_sound");
    const vibrationEnabled = formData.has("timer_vibration");
    const keepScreenAwake = formData.has("keep_screen_awake");
    if (soundEnabled) unlockAudio();
    await Promise.all([
      saveSettingAndQueue("default_rest_seconds", value),
      saveSettingAndQueue("timer_sound_enabled", soundEnabled),
      saveSettingAndQueue("timer_audio_mode", signalAudioMode(formData.get("timer_audio_mode"))),
      saveSettingAndQueue("timer_vibration_enabled", vibrationEnabled),
      saveSettingAndQueue("keep_screen_awake", keepScreenAwake)
    ]);
    await reloadState();
    if (keepScreenAwake) await requestWakeLock();
    else await releaseWakeLock();
    render();
    showToast(uiText("Настройки сохранены", "Settings saved"));
    syncPending();
  });
  document.querySelector("#test-timer-signal")?.addEventListener("click", async (event) => {
    const button = event.currentTarget;
    button.disabled = true;
    const mode = signalAudioMode(new FormData(form).get("timer_audio_mode"));
    const played = await playTimerSignal(true, mode);
    button.disabled = false;
    showToast(played ? (mode === "transient" ? uiText("Сигнал отправлен. Если его не слышно, выключи беззвучный режим и проверь громкость.", "Tone played. If you cannot hear it, turn off silent mode and check the volume.") : uiText("Сигнал отправлен. Если его не слышно, проверь громкость мультимедиа.", "Tone played. If you cannot hear it, check media volume.")) : uiText("Не удалось воспроизвести сигнал. Нажми ещё раз.", "Could not play the tone. Tap again."));
  });
  document.querySelector("#sync-now")?.addEventListener("click", () => {
    synchronizeAll().catch(handleError);
  });
  document.querySelector("#export-data")?.addEventListener("click", exportLocalData);
  document.querySelector("#begin-history-restore")?.addEventListener("click", async () => {
    try {
      if (navigator.onLine) throw new Error(uiText("Сначала переведите устройство в офлайн и закройте другие окна Gym.", "First take this device offline and close other Gym windows."));
      if (!window.confirm(uiText("Подготовить восстановление истории? Закройте другие окна Gym. Обмен остановится до подтверждения восстановленного снимка.", "Prepare to restore history? Close other Gym windows. Sync will pause until you confirm the restored snapshot."))) return;
      await flushDraft();
      historyRestorePending = await beginHistoryRestore();
      render();
    } catch (error) {
      handleError(error);
    }
  });
  document.querySelectorAll("[data-restore-export]").forEach(button=>button.addEventListener("click",async()=>{
    try {
      const checkpoint=await getOne("sync_meta","history_restore:"+button.dataset.restoreExport);
      if (!checkpoint) throw new Error(uiText("Локальная копия недоступна.", "Local copy unavailable."));
      downloadLocalBackup(checkpoint.value,"gym-before-restore");
    } catch (error) {
      handleError(error);
    }
  }));
  document.querySelector("#logout-and-remove-data")?.addEventListener("click", async () => {
    await flushDraft();
    const latest=await getSnapshot();
    if (latest.currentWorkout || latest.syncQueue.length || latest.recovery.some(row=>!row.archived || row.deletedWorkout) ||
      (await getAll("workout_drafts")).length) {
      if (!window.confirm(uiText("На устройстве есть неподтверждённые записи. Скачать JSON перед выходом?", "You have unconfirmed entries. Download JSON before signing out?"))) return;
      await exportLocalData();
    }
    const accepted = window.confirm(
      uiText("Выйти из Gym и удалить данные приложения из этого браузера, включая несинхронизированные записи? Сначала скачайте резервную копию нужных данных.", "Sign out and delete local Gym data, including unsynced entries? Download a backup first.")
    );
    if (!accepted) return;
    try {
      const response = await csrfApiFetch("/auth/logout", { method: "POST" });
      if (!response.ok) throw new Error(uiText("Не удалось завершить серверную сессию", "Could not end the server session"));
      const result = await response.json();
      await clearLocalApplicationData();
      location.replace(result.scope === "gym" ? "/login?signedOut=gym" : "/login");
    } catch (error) {
      handleError(error);
    }
  });
}

async function clearLocalApplicationData() {
  await Promise.allSettled([fitnessArchive.forget(),fitnessJournal.forget(),calculatedE1rm.forget()]);
  await resetLocalDatabase();
  if ("caches" in window) {
    await Promise.all((await caches.keys()).map((cacheName) => caches.delete(cacheName)));
  }
  if ("serviceWorker" in navigator) {
    const registrations = await navigator.serviceWorker.getRegistrations();
    await Promise.all(registrations.map((registration) => registration.unregister()));
  }
}

async function exportLocalData() {
  const {pullVersion: _pullVersion, ...snapshot} = await getSnapshot();
  const capability = snapshot.capability && {...snapshot.capability};
  if (capability) {
    delete capability.fitness_archive_version;
    delete capability.fitness_journal_version;
    delete capability.calculated_e1rm_version;
  }
  const payload = {
    exported_at: new Date().toISOString(),
    app: "Gym",
    version: 1,
    ...snapshot, capability, drafts:await getAll("workout_drafts")
  };
  downloadLocalBackup(payload,"gym-backup");
}

function downloadLocalBackup(payload,prefix) {
  const blob = new Blob([JSON.stringify(payload, null, 2)], {
    type: "application/json"
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `${prefix}-${nowInMoscow().date}.json`;
  link.click();
  URL.revokeObjectURL(url);
  showToast(uiText("Резервная копия подготовлена", "Backup ready"));
}

function renderHistoryRestore() {
  app.innerHTML = `<div class="app-shell route-settings"><main class="app-main">
    <section class="section card">
      <h1>${uiText("Восстановление истории", "Restore history")}</h1>
      <p>${uiText("Обмен со старой очередью приостановлен. Загрузите снимок после подтверждения администратора.", "The old queue is paused. Load a snapshot after the administrator confirms the restore.")}</p>
      <div class="button-row">
        <button class="button secondary" type="button" id="apply-history-restore" ${historyRestoreBusy || !navigator.onLine ? "disabled" : ""}>${uiText("Проверить снимок сервера", "Check server snapshot")}</button>
        <button class="button ghost" type="button" id="export-data">${uiText("Скачать резервную копию", "Download backup")}</button>
        ${apiStatus==="needs_auth" ? uiText("<button class=\"button ghost\" type=\"button\" id=\"restore-sign-in\">Войти снова</button>", "<button class=\"button ghost\" type=\"button\" id=\"restore-sign-in\">Sign in again</button>") : ""}
      </div>
    </section>
  </main></div>`;
  document.querySelector("#export-data").addEventListener("click",()=>exportLocalData().catch(handleError));
  document.querySelector("#restore-sign-in")?.addEventListener("click",redirectToLogin);
  document.querySelector("#apply-history-restore").addEventListener("click",applyHistoryRestore);
}

async function applyHistoryRestore() {
  if (historyRestoreBusy || !historyRestorePending) return;
  const pending = historyRestorePending;
  historyRestoreBusy = true;
  render();
  try {
    const identity = await refreshAuthSession();
    if (identity.username !== pending.owner) throw new Error(uiText("Для восстановления войдите в прежний аккаунт Gym.", "Sign in to the original Gym account to restore history."));
    const capabilityResponse = await apiFetch("/api/capabilities",{cache:"no-store"});
    const capability = capabilityResponse.ok ? await capabilityResponse.json() : null;
    if (!capability?.protocols?.includes(2) || capability.bootstrap_schema !== 2 ||
      (capability.pull && capability.pull.mode !== "version")) throw new Error(uiText("Нужен совместимый сервер Gym.", "A compatible Gym server is required."));
    const response = await apiFetch("/api/v2/bootstrap",{cache:"no-store"});
    if (!response.ok) throw new Error(uiText("Не удалось получить снимок. Повторите после восстановления связи.", "Could not load the snapshot. Try again when online."));
    const body = await response.json();
    if (!validRestoreSnapshot(body)) throw new Error(uiText("Снимок неполный или несовместимый. Данные на устройстве сохранены.", "Snapshot incomplete or incompatible. Local data is intact."));
    if (!window.confirm(`${uiText("Применить проверенный снимок? Ревизия", "Apply the verified snapshot? Revision")} ${body.dataset_rev}, ${uiText("тренировок", "workouts")} ${body.sessions.length}, ${uiText("подходов", "sets")} ${body.sets.length}. ${uiText("Старая очередь останется в копии до восстановления.", "A pre-restore copy will retain the old queue.")}`)) return;
    if (!await restoreHistory(body,pending)) throw new Error(uiText("Снимок уже применён в другом окне или восстановление отменено.", "The snapshot was applied elsewhere or recovery was cancelled."));
    workoutDrafts.clear();
    await Promise.allSettled([fitnessArchive.forget(),fitnessJournal.forget(),calculatedE1rm.forget()]);
    await ensureDefaultSettings();
    await reloadState();
    location.hash = "#/settings";
    await synchronizeAll({notify:false});
    showToast(uiText("История восстановлена. Копия прежнего устройства доступна в диагностике.", "History restored. Find the previous device copy in diagnostics."));
  } catch (error) {
    handleError(error);
  } finally {
    historyRestoreBusy = false;
    render();
  }
}

const supplementalVersion = key => async () => {
  const response = await apiFetch("/api/capabilities",{cache:"no-store"});
  if (!response.ok) throw new Error("Capabilities unavailable");
  return (await response.json())[key];
};
const archiveFilters = {group:"pending",year:"all",day:"",limit:40};
const fitnessArchive = createFitnessArchive(apiFetch,()=>{
  if (["history","archive"].includes(routeParts()[0])) render();
}, {lookupVersion:supplementalVersion("fitness_archive_version")});
const fitnessJournal = createFitnessJournal(apiFetch,()=>{
  if (["history","archive","reports","session","day","progress"].includes(routeParts()[0])) render();
}, supplementalVersion("fitness_journal_version"));

const calculatedE1rm = createFitnessArchive(apiFetch,()=>{
  if (routeParts()[0] === "progress") render();
}, { cacheKey: "calculated_e1rm_offline_v1", readPath: "/api/v2/calculated-e1rm", validateRows: validCalculatedRows,
  lookupVersion:supplementalVersion("calculated_e1rm_version") });

let pulledChanges = false;
const coordinator = createSyncCoordinator({
  pull:pullServerData,
  csrf:csrfApiFetch,
  status(value) { apiStatus=value;refreshConnection(); },
  async refreshed(update) {
    try {
      let workoutChanged=false;
      const readAt=choiceCommit;
      const snapshot=update && await getWorkoutSnapshot(update.sessionId);
      if (snapshot?.session && !snapshot.session.pending_delete && !snapshot.pendingRestore &&
          !pulledChanges && snapshot.workout?.session_id===update.sessionId &&
          state.currentWorkout?.session_id===update.sessionId &&
          samePullVersion(state.pullVersion,update.from) && samePullVersion(snapshot.pullVersion,update.to)) {
        workoutChanged=applyWorkoutSnapshot({...snapshot,workout:withCurrentChoice(snapshot.workout,readAt)});
        state.pullVersion=snapshot.pullVersion;
        state.settings.last_sync_at=snapshot.lastSync;
        state.settings.server_metadata=snapshot.metadata;
      } else {
        await reloadState();
      }
      refreshConnection();
      if ((workoutChanged || pulledChanges || ["settings","session"].includes(routeParts()[0])) &&
          !isSavingSet && !document.activeElement?.matches("input,select,textarea")) {
        pulledChanges=false;
        render();
      }
    } catch (error) {
      handleError(error);
    }
  }
});
function syncPending(options) { return coordinator.wake(options); }

async function pullServerData() {
  if ((await getOne("sync_meta","pending_history_restore"))?.value) return false;
  if (!navigator.onLine) { apiStatus="unavailable";refreshConnection();return false; }
  const result=await apiFetch("/api/capabilities",{cache:"no-store"});
  if (result.status >= 500) throw new Error(uiText("Проверка версии Gym временно недоступна.", "Gym version check temporarily unavailable."));
  if (!result.ok) { apiStatus="upgrade";refreshConnection();return false; }
  const capability=await result.json();
  fitnessArchive.refresh(capability.fitness_archive_version);
  fitnessJournal.refresh(capability.fitness_journal_version);
  calculatedE1rm.refresh(capability.calculated_e1rm_version);
  if (!capability.protocols?.includes(2)) {apiStatus="upgrade";refreshConnection();return false;}
  await setMeta("capability",capability);
  const known=await readPullVersion();
  const offered=capability.pull?.version;
  if (capability.pull && (!validPullVersion(offered) || !["version","delta"].includes(capability.pull.mode))) {
    throw new Error(uiText("Сервер вернул несовместимую версию Gym", "The server returned an incompatible Gym version"));
  }
  if (samePullVersion(known,offered)) {
    const unchanged = samePullVersion(state.pullVersion, known) && !state.syncQueue.length &&
      state.capability?.uuid_creation === capability.uuid_creation;
    state.capability = capability;
    return {version:known, cached:true, unchanged};
  }
  let response;
  let body;
  const recent = capability.pull?.recent===1 && known && known.catalog_rev===offered?.catalog_rev;
  if ((capability.pull?.mode==="delta" || recent) && known?.generation===offered.generation &&
      known.catalog_schema===offered.catalog_schema) {
    const query = new URLSearchParams({after:JSON.stringify(known)});
    response=await apiFetch("/api/v2/changes?"+query,{cache:"no-store"});
    if (response.ok) {
      body=await response.json();
      if (body.kind !== "delta" || !Array.isArray(body.changes) || (recent &&
          (!samePullVersion(body.from,known) || body.version?.catalog_rev!==known.catalog_rev ||
           body.version.cursor<=known.cursor || body.version.dataset_rev<=known.dataset_rev || !body.changes.length))) {
        throw new Error("Invalid Gym delta response");
      }
    } else if (response.status !== 409 && response.status !== 404) {
      apiStatus=response.status===426?"upgrade":"unavailable";
      refreshConnection();return false;
    }
  }
  if (!body) {
    response=await apiFetch("/api/v2/bootstrap"+(offered?"?pull=1":""),{cache:"no-store"});
    if (response.status >= 500) throw new Error(uiText("История Gym временно недоступна.", "Gym history temporarily unavailable."));
    if (!response.ok) { apiStatus=response.status===426?"upgrade":"unavailable";refreshConnection();return false; }
    body=await response.json();
    if (body.protocol!==2 || !Number.isSafeInteger(body.dataset_rev) || body.dataset_rev<0 ||
        (offered && (!validPullVersion(body.version) || body.version.dataset_rev!==body.dataset_rev))) {
      throw new Error(uiText("Сервер вернул несовместимые данные. Локальная копия сохранена.", "Incompatible server data. Your local copy is intact."));
    }
  }
  const merged = offered || known ? await mergePull(body,known) : {changed:await mergeBootstrap(body)};
  if (merged.retry) return false;
  pulledChanges ||= merged.changed;
  apiStatus="ok";
  return {version:body.version ?? null};
}

async function synchronizeAll({notify=true, cachedStartup=false}={}) {
  await flushDraft();
  try {
    const previousCapability=state.capability?.uuid_creation;
    let unchanged = false;
    const sent=await syncPending({manual:notify,
      ...(cachedStartup ? {onUnchanged:() => { unchanged = true; }} : {})});
    if (unchanged) return sent;
    if (pulledChanges || previousCapability!==state.capability?.uuid_creation || routeParts()[0]==="settings") render();
    else refreshConnection();
    if (notify && sent && !state.syncQueue.length && apiStatus==="ok") showToast(uiText("Данные синхронизированы", "Synced"));
    return sent;
  } catch (error) {
    if (error.status!==401) apiStatus="unavailable";
    refreshConnection();
    if (notify) showToast(error.status===401?uiText("Записи на устройстве. Нужно снова войти.", "Your data is on this device. Sign in again."):uiText("Связь с сервером недоступна. Записи на устройстве.", "Server unavailable. Entries are on this device."));
    return false;
  }
}

function handleError(error) {
  console.error(error);
  showToast(error?.message || uiText("Что-то пошло не так", "Something went wrong"));
}

let pwaCoreReady=false,chartOfflineReady=false;
let pwaNotice=null;
function applyPwaNotice() {
  const item=document.querySelector("#pwa-notice");
  if (!item || !pwaNotice) return;
  item.textContent=pwaNotice.label;
  item.hidden=false;
  item.onclick=()=>Promise.resolve().then(pwaNotice.action).catch(handleError);
}
function registerServiceWorker() {
  return setupPwa({
    chartReady(value) {
      chartOfflineReady=value;
      const label=document.getElementById("offline-status");
      if (label) label.textContent=offlineLabel();
    },
    safe:()=>!state.currentWorkout && !hasUnsavedReportComment() && !draftDirty && !isSavingSet && !isStartingWorkout && !isFinishingWorkout && !isResumingWorkout,
    flush:flushDraft,
    compatible:async()=> {
      try {
        const response=await apiFetch("/api/capabilities",{cache:"no-store"});
        const data=response.ok?await response.json():null;
        return data?.protocols?.includes(2) && data.bootstrap_schema===2;
      } catch {return false;}
    },
    ready:value=>{
      pwaCoreReady=value;
      const label=document.querySelector("#offline-status");
      if (label) label.textContent=offlineLabel();
    },
    show:(label,action)=>{pwaNotice={label,action};applyPwaNotice();}
  });
}
function offlineLabel() { return pwaCoreReady && state.exercises.length ? `${uiText("Без сети можно записывать подходы.", "You can log sets offline.")} ${chartOfflineReady?uiText("Графики доступны.", "Charts available."):uiText("Для подготовки графиков нужно подключение.", "Connect to prepare charts.")}${state.syncQueue.length?uiText(" Есть данные в очереди на устройстве.", " Entries waiting to sync."):""}` :
  state.exercises.length ? uiText("Каталог загружен. Для работы без сети открой приложение снова после установки.", "Library ready. Reopen Gym after installation to use it offline.") :
  uiText("Для работы без сети сначала загрузи каталог", "Download the library first for offline use"); }

async function initialize() {
  historyRestorePending = (await getOne("sync_meta","pending_history_restore"))?.value || null;
  if (historyRestorePending) {
    render();
    registerServiceWorker().catch(handleError);
    return;
  }
  await removePrepared(null, {expiredOnly:true});
  await ensureDefaultSettings();
  await repairMissingWorkout();
  await reloadState();
  if (state.syncQueue.some(op=>op.phase==="prepared")) setTimeout(()=>removePrepared(null,{expiredOnly:true}).then(reloadState).catch(handleError),26000);
  for (const row of await getAll("workout_drafts")) workoutDrafts.set(row.key,row.value);
  if (!navigator.onLine) await Promise.allSettled([fitnessArchive.restoreOffline(),fitnessJournal.restoreOffline(),calculatedE1rm.restoreOffline()]);
  if (location.hash === expandedChartRoute && !expandedNavigation) history.replaceState(null,"","#/progress");
  if (!location.hash) history.replaceState(history.state, "", "#/dashboard");
  render();
  registerServiceWorker().catch((error) => console.warn("Service worker:", error));
  await requestWakeLock();

  try {
    await refreshAuthSession();
    await synchronizeAll({notify:false,cachedStartup:true});
    await resolveStaleWorkout();
  } catch (error) {
    console.warn("Running from local IndexedDB cache:", error);
    if (!state.exercises.length) showToast(uiText("Сервер недоступен: открыт локальный кэш", "Server unavailable. Using local data"));
  }
}

const desktopLayout = matchMedia("(min-width: 900px)");
const root = document.documentElement;
let chromeObserver;
let headerBarHeight = 0;
let previousScrollTop = 0;
let downwardScroll = 0;

function revealDesktopMenu() {
  root.classList.remove("desktop-menu-hidden");
  downwardScroll = 0;
}

function updateDesktopMenu() {
  if (!desktopLayout.matches) return;
  // Safari may report positions outside the document while rubber-banding.
  const maxScrollTop = document.scrollingElement.scrollHeight - root.clientHeight;
  const scrollTop = Math.max(0, Math.min(window.scrollY, maxScrollTop));
  const delta = scrollTop - previousScrollTop;
  if (delta === 0) return;
  previousScrollTop = scrollTop;
  if (scrollTop <= headerBarHeight || delta < 0 || document.querySelector(".header-bar :focus-visible")) {
    revealDesktopMenu();
    return;
  }
  downwardScroll += delta;
  if (downwardScroll >= 8) root.classList.add("desktop-menu-hidden");
}

function observeChrome() {
  chromeObserver?.disconnect();
  if (!globalThis.ResizeObserver) return;
  chromeObserver=new ResizeObserver(updateKeyboardInset);
  for (const section of document.querySelectorAll(".app-header,.header-bar,.set-save-dock,.bottom-nav,.workout-entry-column")) chromeObserver.observe(section);
}
function updateKeyboardInset() {
  const viewport = window.visualViewport;
  const editing = Boolean(document.activeElement?.closest("#add-set-form")) && document.activeElement.matches("input, textarea");
  const inset = viewport && editing && viewport.scale <= 1.05 ? Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop) : 0;
  const top=document.querySelector(".app-header")?.offsetHeight||0;
  headerBarHeight=document.querySelector(".header-bar")?.offsetHeight||0;
  const dock=document.querySelector(".set-save-dock")?.offsetHeight||0;
  const nav=document.querySelector(".bottom-nav");
  const entry=document.querySelector(".workout-entry-column")?.getBoundingClientRect();
  const keyboard=inset>100;
  const mobile=!desktopLayout.matches;
  const navHeight=mobile&&!keyboard&&nav?.offsetHeight?nav.offsetHeight+14:0;
  const short=Boolean(dock && (viewport?.height||innerHeight)-top-dock-navHeight < 160);
  root.style.setProperty("--keyboard-inset",`${inset}px`);
  root.style.setProperty("--header-height",`${top}px`);
  root.style.setProperty("--header-bar-height",`${headerBarHeight}px`);
  root.style.setProperty("--nav-height",`${navHeight}px`);
  root.style.setProperty("--save-height",`${short?0:dock}px`);
  if (!mobile && entry?.width) {
    root.style.setProperty("--entry-left",`${entry.left}px`);
    root.style.setProperty("--entry-width",`${entry.width}px`);
  }
  root.classList.toggle("keyboard-open",keyboard);
  root.classList.toggle("short-workout",short);
  if (nav) nav.inert=keyboard;
}
window.visualViewport?.addEventListener("resize", updateKeyboardInset);
window.visualViewport?.addEventListener("scroll", updateKeyboardInset);
window.addEventListener("scroll", updateDesktopMenu, { passive: true });
desktopLayout.addEventListener("change", () => {
  previousScrollTop = window.scrollY;
  revealDesktopMenu();
  updateKeyboardInset();
});
document.addEventListener("focusin", (event) => {
  if (desktopLayout.matches && event.target.closest(".header-bar")) revealDesktopMenu();
  updateKeyboardInset();
});
document.addEventListener("focusout", () => requestAnimationFrame(updateKeyboardInset));
window.addEventListener("hashchange", event => {
  const oldHash = new URL(event.oldURL).hash;
  if (oldHash==="#/history") journalUi.scroll=window.scrollY;
  const chartClosed = oldHash === expandedChartRoute && location.hash === "#/progress";
  const chartResume = location.hash === expandedChartRoute && expandedNavigation;
  if (chartClosed && expandedNavigation) expandedNavigation.view = null;
  else if (!chartResume && !(routeParts()[0] === "session" && routeParts()[2] === "chart")) expandedNavigation = null;
  const activityDay = /^#\/day\/(\d{4}-\d{2}-\d{2})\/activity$/.exec(new URL(event.oldURL).hash)?.[1];
  const returning = activityDay && routeParts()[0] === "progress";
  if (returning) activityUi.day = activityDay;
  flushDraft().catch(()=>{});
  chartSelecting = false;
  revealDesktopMenu();
  previousScrollTop = 0;
  render();
  if (chartResume) {
    requestAnimationFrame(() => {
      if (location.hash === expandedChartRoute) showExpandedFromNavigation();
    });
    return;
  }
  if (chartClosed && expandedNavigation) {
    const { scroll } = expandedNavigation;
    requestAnimationFrame(() => {
      if (location.hash !== "#/progress") return;
      window.scrollTo({top:scroll,behavior:"instant"});
      document.querySelector("#open-expanded-progress-chart")?.focus({preventScroll:true});
    });
    return;
  }
  if (location.hash==="#/history" && /^#\/(session|day)\//.test(oldHash) && journalUi.scroll) {
    window.scrollTo({top:journalUi.scroll,behavior:"instant"});
    return;
  }
  if (location.hash === "#/progress/rhythm") {
    document.getElementById("activity-title")?.focus({preventScroll:true});
    document.getElementById("activity-rhythm")?.scrollIntoView({block:"start",behavior:"instant"});
    return;
  }
  if (routeParts()[0] === "progress" && routeParts()[1] === "calendar") {
    const returningToCalendar = /^#\/(session|day)\//.test(oldHash);
    const target = returningToCalendar && document.querySelector('.calendar-date[aria-pressed="true"]');
    (target || document.getElementById("calendar-heading"))?.focus({preventScroll:true});
  }
  const marker = returning && document.querySelector(`.rhythm-day-grid [data-activity-day="${activityDay}"]`);
  if (marker) {
    marker.focus({preventScroll:true});
    marker.scrollIntoView({block:"center",behavior:"instant"});
  } else window.scrollTo({top:0,behavior:"instant"});
});
window.addEventListener("online", () => {
  if (historyRestorePending) render();
  else synchronizeAll({notify:false});
});
window.setInterval(() => resolveStaleWorkout().catch(handleError), 60_000);
window.addEventListener("offline", render);
window.addEventListener("gym-database-blocked", () => showToast(uiText("Закрой другую вкладку Gym, чтобы обновить хранилище. Данные сохранены.", "Close the other Gym tab to upgrade storage. Your data is safe.")));
window.addEventListener("gym-database-versionchange",()=>{flushDraft().catch(()=>{});});
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState!=="visible") flushDraft().catch(()=>{});
  if (document.visibilityState === "visible") {
    syncPending();
    recoverAudioAutomatically().catch(handleError);
    resolveStaleWorkout().catch(handleError);
    requestWakeLock().catch(handleError);
    updateTimerClock();
  } else if (state.settings.timer_sound_enabled !== false) {
    flushDraft().catch(()=>{});
    audioStatus = "recovering";
    updateAudioStatus();
  }
});
document.addEventListener("pointerdown", armAudioFromGesture, {
  capture: true,
  passive: true
});
document.addEventListener("keydown", armAudioFromGesture, { capture: true });
window.addEventListener("pageshow", () => {
  recoverAudioAutomatically().catch(handleError);
});
window.addEventListener("beforeinstallprompt", (event) => {
  event.preventDefault();
  deferredInstallPrompt = event;
  render();
});
window.setInterval(updateTimerClock, 250);

initialize().catch(handleError);
