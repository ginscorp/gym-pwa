import { normalizeTime } from "./entity-contract.js";

export const WORKOUT_STALE_AFTER_MS = 4 * 60 * 60 * 1000;
export const WORKOUT_IDLE_AFTER_MS = 20 * 60 * 1000;
export const WORKOUT_FINISH_GRACE_SECONDS = 5 * 60;
export const WORKOUT_RESTART_PROMPT_MS = 30 * 60 * 1000;
const MAX_RECORDED_WORKOUT_SECONDS = 12 * 60 * 60;

function timestamp(value) {
  const parsed = Date.parse(value || "");
  return Number.isFinite(parsed) ? parsed : null;
}

function lastSetTime(workout, sets, startedAtMs, nowMs) {
  const times = sets
    .filter((set) => set.session_id === workout.session_id)
    .map((set) => timestamp(set.recorded_at_utc))
    .filter((time) => Number.isFinite(time) && time >= startedAtMs && time <= nowMs);
  return times.length ? Math.max(...times) : null;
}

function resumedAtTime(workout, startedAtMs, nowMs) {
  const resumedAtMs = timestamp(workout?.resumed_at);
  return Number.isFinite(resumedAtMs) && resumedAtMs >= startedAtMs && resumedAtMs <= nowMs
    ? resumedAtMs : startedAtMs;
}

export function workoutStartTime(session) {
  const time = normalizeTime(session?.local_start_time);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(session?.local_date || "") || !time) return null;
  return timestamp(`${session.local_date}T${time}+03:00`);
}

export function canResumeWorkout(session, {
  today, nowMs = Date.now(), activeWorkout = null, deletedSessionIds = []
} = {}) {
  const start = workoutStartTime(session);
  return Boolean(session?.session_id && session.local_date === today &&
    session.timezone === "UTC" && !activeWorkout &&
    !deletedSessionIds.includes(session.session_id) && Number.isFinite(start) &&
    start <= nowMs && nowMs - start <= MAX_RECORDED_WORKOUT_SECONDS * 1000);
}

export function recentWorkoutToResume(sessions, {
  completedWorkout = null, nowMs = Date.now(), ...options
} = {}) {
  return sessions.filter(session => canResumeWorkout(session, { ...options, nowMs }))
    .map(session => {
      const saved = completedWorkout?.session_id === session.session_id ? completedWorkout : null;
      const duration = Number(session.duration_seconds);
      const end = saved && !saved.automatic ? timestamp(saved.completed_at)
        : session.duration_seconds != null && Number.isFinite(duration) && duration >= 0
          ? workoutStartTime(session) + duration * 1000 : null;
      return { session, end };
    })
    .filter(({ end }) => Number.isFinite(end) && nowMs >= end && nowMs - end <= WORKOUT_RESTART_PROMPT_MS)
    .sort((a, b) => b.end - a.end || b.session.session_id.localeCompare(a.session.session_id))[0]?.session || null;
}

export function resumedWorkoutState(session, sets, {
  completedWorkout = null, availableExerciseIds = [], lastInputs = {}, nowMs = Date.now(), ...options
} = {}) {
  if (!canResumeWorkout(session, { ...options, nowMs })) return null;
  const saved = completedWorkout?.session_id === session.session_id ? completedWorkout : null;
  const allowed = new Set(availableExerciseIds);
  const sessionSets = sets.filter(set => set.session_id === session.session_id)
    .sort((a, b) => `${a.local_datetime} ${a.set_id}`.localeCompare(`${b.local_datetime} ${b.set_id}`));
  const exerciseIds = [...new Set([...(saved?.selected_exercise_ids || []), ...sessionSets.map(set => set.exercise_id)])]
    .filter(id => allowed.has(id));
  if (!exerciseIds.length) return null;
  const start = workoutStartTime(session);
  const savedStart = timestamp(saved?.started_at);
  const activeId = saved?.active_exercise_id || sessionSets.at(-1)?.exercise_id;
  return {
    key: "active", session_id: session.session_id,
    selected_exercise_ids: exerciseIds,
    active_exercise_id: exerciseIds.includes(activeId) ? activeId : exerciseIds[0],
    template_id: saved?.template_id || "free",
    template_name: saved?.template_name || "Продолжение тренировки",
    started_at: new Date(Number.isFinite(savedStart) && Math.abs(savedStart - start) < 1000 ? savedStart : start).toISOString(),
    resumed_at: new Date(nowMs).toISOString(),
    last_inputs: { ...lastInputs, ...(saved?.last_inputs || {}) },
    exercise_history: {},
    timer: { active: false, done: false, notified: false, sound_pending: false, endAt: null, duration: 0, source: "manual" }
  };
}

export function workoutCompletionDuration(workout, sets, { nowMs = Date.now() } = {}) {
  const startedAtMs = timestamp(workout?.started_at);
  const elapsedSeconds = Number.isFinite(startedAtMs)
    ? Math.round((nowMs - startedAtMs) / 1000) : null;
  if (!Number.isFinite(elapsedSeconds) || elapsedSeconds < 0) {
    return { durationSeconds: null, adjusted: false };
  }
  const lastRecordedSetMs = lastSetTime(workout, sets, startedAtMs, nowMs);
  const lastActivityMs = Math.max(lastRecordedSetMs || startedAtMs, resumedAtTime(workout, startedAtMs, nowMs));
  const adjusted = Number.isFinite(lastRecordedSetMs) && nowMs - lastActivityMs >= WORKOUT_IDLE_AFTER_MS;
  const durationSeconds = adjusted
    ? Math.min(elapsedSeconds, Math.round((lastActivityMs - startedAtMs) / 1000) + WORKOUT_FINISH_GRACE_SECONDS)
    : elapsedSeconds;
  return { durationSeconds: durationSeconds <= MAX_RECORDED_WORKOUT_SECONDS ? durationSeconds : null, adjusted };
}

export function completedTimerState(timer, soundEnabled) {
  return {
    ...timer,
    active: false,
    done: true,
    notified: true,
    sound_pending: Boolean(soundEnabled)
  };
}

export function timerStateAfterSignal(timer, soundPlayed) {
  return soundPlayed ? { ...timer, sound_pending: false } : timer;
}

export function staleWorkoutResolution(
  workout,
  sets,
  { nowMs = Date.now(), staleAfterMs = WORKOUT_STALE_AFTER_MS } = {}
) {
  if (!workout?.session_id) return null;
  const startedAtMs = timestamp(workout.started_at);
  if (!Number.isFinite(startedAtMs)) return null;

  const sessionSets = sets.filter((set) => set.session_id === workout.session_id);
  const lastRecordedSetMs = lastSetTime(workout, sessionSets, startedAtMs, nowMs);
  const lastActivityMs = Math.max(startedAtMs, lastRecordedSetMs || startedAtMs, resumedAtTime(workout, startedAtMs, nowMs));
  const inactivityMs = nowMs - lastActivityMs;
  if (!Number.isFinite(inactivityMs) || inactivityMs < staleAfterMs) return null;

  if (!sessionSets.length) {
    return {
      action: "discard",
      inactivitySeconds: Math.round(inactivityMs / 1000),
      durationSeconds: null
    };
  }

  const recordedDurationSeconds = Number.isFinite(lastRecordedSetMs)
    ? Math.round((lastActivityMs - startedAtMs) / 1000)
    : null;
  return {
    action: "finish",
    inactivitySeconds: Math.round(inactivityMs / 1000),
    durationSeconds:
      Number.isFinite(recordedDurationSeconds) &&
      recordedDurationSeconds >= 0 &&
      recordedDurationSeconds + WORKOUT_FINISH_GRACE_SECONDS <= MAX_RECORDED_WORKOUT_SECONDS
        ? Math.min(Math.round((nowMs - startedAtMs) / 1000), recordedDurationSeconds + WORKOUT_FINISH_GRACE_SECONDS)
        : null
  };
}
