const exercisesWithWarmupPair = new Set([
  "ex_chest_press_plate_loaded",
  "ex_scott_curl_machine"
]);

const cache = new WeakMap();
const noSessions = Object.freeze([]);

export const LEGACY_ARCHIVE_PREFIX = "fitness_point_legacy_2014_2018_v1";

export function isLegacyFitnessPoint(session) {
  return session?.source?.startsWith(LEGACY_ARCHIVE_PREFIX + "|") ?? false;
}

export function fitnessPointCoverage(session) {
  const stamp = /^(?:fitness_point_backfill_v1|fitness_point_legacy_2014_2018_v1)\|(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})\|([1-9]\d{0,2})\|([1-9]\d{0,2})$/
    .exec(session?.source ?? "");
  if (!stamp) return null;
  const [, admittedAt, recorded, expected] = stamp;
  const included = Number(recorded);
  const total = Number(expected);
  return included <= total ? { admittedAt, included, total, complete: included === total, ...(isLegacyFitnessPoint(session) ? { legacy: true } : {}) } : null;
}

export function fitnessPointCoverageLabel(coverage, unit = "подходов") {
  const scope = coverage.complete ? "полный перенос" : "частичный перенос";
  return `История тренировок${coverage.legacy ? " 2014–2018" : ""} · ${scope} · ${coverage.included} из ${coverage.total} ${unit}`;
}

export function archivalEvidenceAvailable(earlierAdmission, targetDay, targetAdmission) {
  if (!earlierAdmission) return true;
  if (targetAdmission) return earlierAdmission <= targetAdmission;
  return earlierAdmission.slice(0, 10) < targetDay;
}

function bySetNumber(a, b) {
  return a.set_number - b.set_number;
}

function warmupPair(sets) {
  const [first, second, ...rest] = sets;
  return rest.length > 0 &&
    exercisesWithWarmupPair.has(first.exercise_id) &&
    Number(first.reps) === 12 && Number(second.reps) === 6 &&
    first.weight_effective_kg < second.weight_effective_kg &&
    rest.every(set => second.weight_effective_kg < set.weight_effective_kg);
}

function lighterStart(sets) {
  for (const count of [2, 1]) {
    const leading = sets.slice(0, count);
    const following = sets.slice(count, count + 3);
    if (following.length < 3) continue;
    if (count === 2 && leading[0].weight_effective_kg > leading[1].weight_effective_kg) continue;
    const heaviestLead = Math.max(...leading.map(set => set.weight_effective_kg));
    const lightestFollowing = Math.min(...following.map(set => set.weight_effective_kg));
    // A substantial gap plus a repeat on another day keeps isolated light sets in the workload.
    if (lightestFollowing > 0 && heaviestLead <= lightestFollowing * 0.75) return count;
  }
  return 0;
}

export function classifyWarmups(sets, sessions = noSessions) {
  const cached = cache.get(sets);
  if (cached?.sessions === sessions) return cached.warmups;

  const archives = new Map(sessions.map(session => [session.session_id, fitnessPointCoverage(session)]));

  const workouts = new Map();
  for (const set of sets) {
    if (!set.session_id || !set.exercise_id || set.pending_delete) continue;
    const key = `${set.session_id}/${set.exercise_id}`;
    if (!workouts.has(key)) workouts.set(key, []);
    workouts.get(key).push(set);
  }

  const warmups = new Map();
  const candidates = new Map();
  for (const group of workouts.values()) {
    const ordered = group.sort(bySetNumber);
    const archive = archives.get(ordered[0].session_id);
    // Incomplete archives can be missing the working portion of an exercise.
    if (archive && !archive.complete) continue;
    if (ordered.some((set, index) =>
      Number(set.set_number) !== index + 1 || typeof set.weight_effective_kg !== "number" ||
      !Number.isFinite(set.weight_effective_kg) || set.weight_effective_kg < 0)) continue;

    if (warmupPair(ordered)) {
      warmups.set(ordered[0], "pattern");
      warmups.set(ordered[1], "pattern");
      continue;
    }

    const count = lighterStart(ordered);
    const day = ordered[0].local_date;
    if (!count || !day) continue;
    const key = `${ordered[0].exercise_id}/${count}`;
    if (!candidates.has(key)) candidates.set(key, { earliestByAdmission: new Map(), groups: [] });
    const entry = candidates.get(key);
    const admittedAt = archive?.admittedAt ?? "";
    const earliest = entry.earliestByAdmission.get(admittedAt);
    if (!earliest || day < earliest) entry.earliestByAdmission.set(admittedAt, day);
    entry.groups.push({ day, admittedAt, sets: ordered.slice(0, count) });
  }

  for (const { earliestByAdmission, groups } of candidates.values()) {
    for (const target of groups) {
      for (const [admission, day] of earliestByAdmission) {
        if (day >= target.day || !archivalEvidenceAvailable(admission, target.day, target.admittedAt)) continue;
        for (const set of target.sets) warmups.set(set, "estimated");
        break;
      }
    }
  }

  cache.set(sets, { sessions, warmups });
  return warmups;
}

export function workingSets(sets, warmups = classifyWarmups(sets)) {
  return sets.filter(set => !warmups.has(set));
}
