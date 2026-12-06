function byLoad(sets) {
  const loads = new Map();
  for (const set of sets) {
    const weight = set.weight_effective_kg;
    const reps = Number(set.reps);
    if (set.pending_delete || !Number.isFinite(weight) || weight < 0 || !Number.isInteger(reps) || reps < 1) continue;
    const group = loads.get(weight) || {sets: 0, reps: 0};
    group.sets += 1;
    group.reps += reps;
    loads.set(weight, group);
  }
  return loads;
}

// The series already represents one exercise, the current period and set scope.
export function compareExerciseSessions(series, selection = {}) {
  if (series.length < 2) return null;
  const sessions = new Map(series.map(point => [point.sessionId, point]));
  const right = sessions.get(selection.right) || series.at(-1);
  const left = sessions.get(selection.left) || series.at(-2);
  const baseline = left === right ? (series.at(-1) === right ? series.at(-2) : series.at(-1)) : left;

  const leftLoads = byLoad(baseline.sets);
  const rightLoads = byLoad(right.sets);
  const loads = [...leftLoads.keys()].filter(weight => rightLoads.has(weight)).sort((a,b) => b-a);
  const values = loads.map(weight => {
    const a = leftLoads.get(weight);
    const b = rightLoads.get(weight);
    return {weight, a, b, delta: a.sets === b.sets ? b.reps - a.reps : null};
  });
  const match = values.find(item => item.weight === selection.weight) ||
    values.find(item => item.delta !== null) || values[0] || null;
  return {baseline, right, loads, match};
}
