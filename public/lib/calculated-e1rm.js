import { exerciseMetricProfile } from "../config/training-config.js";
import { inDateRange } from "./analytics.js";
import { calculateSetMetrics, effectiveWeight } from "./calculations.js";
import { SESSION_ID, SET_ID } from "./entity-contract.js";
import { orderExerciseSets } from "./set-order.js";

export const CALCULATED_E1RM_FORMULA = "gym-epley-1-12-v1";
const fields = ["setId", "sessionId", "date", "exerciseId", "inputKg", "weightEffectiveKg", "volumeKg", "reps", "e1rmLoadKg", "value"];

export function validCalculatedRows(rows) {
  if (!Array.isArray(rows) || rows.length > 5000) return false;
  const ids = new Set();
  for (const row of rows) {
    if (!row || Object.keys(row).length !== fields.length || !fields.every(key => Object.hasOwn(row, key)) ||
        typeof row.setId !== "string" || !SET_ID.test(row.setId) || ids.has(row.setId) ||
        typeof row.sessionId !== "string" || !SESSION_ID.test(row.sessionId) ||
        typeof row.exerciseId !== "string" || !/^ex_[a-z0-9_]+$/.test(row.exerciseId) ||
        typeof row.date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(row.date) ||
        ![row.inputKg, row.weightEffectiveKg, row.volumeKg, row.e1rmLoadKg, row.value].every(n => Number.isFinite(n) && n > 0) ||
        !Number.isInteger(row.reps) || row.reps <= 0) return false;
    const profile = exerciseMetricProfile(row.exerciseId);
    const metrics = calculateSetMetrics(row.inputKg, row.reps, profile);
    if (row.weightEffectiveKg !== metrics.weightEffectiveKg || row.volumeKg !== metrics.volumeKg ||
        row.e1rmLoadKg !== effectiveWeight(row.inputKg, profile.e1rmMultiplier) ||
        row.value !== metrics.estimated1rmKg) return false;
    ids.add(row.setId);
  }
  return true;
}

export function matchesCalculatedSet(row, set) {
  return set && !set.pending_delete &&
    set.set_id === row.setId && set.session_id === row.sessionId && set.local_date === row.date &&
    set.exercise_id === row.exerciseId && set.reps === row.reps && set.weight_input_kg === row.inputKg &&
    set.weight_effective_kg === row.weightEffectiveKg && set.volume_kg === row.volumeKg;
}

export function calculatedE1rmSeries(rows, sets, exerciseId, range) {
  const eligibleSets = new Map(sets.filter(set => set.exercise_id === exerciseId).map(set => [set.set_id, set]));
  const sessions = new Map();
  for (const row of rows) {
    if (row.exerciseId !== exerciseId || !inDateRange(row.date, range)) continue;
    const set = eligibleSets.get(row.setId);
    if (!matchesCalculatedSet(row, set)) continue;
    const point = sessions.get(row.sessionId) ?? { sessionId: row.sessionId, date: row.date, time: set.local_time, sets: [] };
    point.sets.push(set);
    if (!point.calculation || row.value > point.calculation.value) {
      point.calculation = row;
      point.calculatedE1rm = row.value;
    }
    sessions.set(row.sessionId, point);
  }
  return [...sessions.values()].map(point => ({ ...point, sets: orderExerciseSets(point.sets) })).sort((a, b) =>
    a.date.localeCompare(b.date) || String(a.time ?? "").localeCompare(String(b.time ?? "")) || a.sessionId.localeCompare(b.sessionId));
}
