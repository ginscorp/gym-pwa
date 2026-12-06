export function roundOne(value) {
  return Math.round((Number(value) + Number.EPSILON) * 10) / 10;
}

function positiveMultiplier(value, fallback = 1) {
  const multiplier = Number(value);
  return Number.isFinite(multiplier) && multiplier > 0 ? multiplier : fallback;
}

export function effectiveWeight(inputWeight, weightRuleOrMultiplier = 1) {
  const input = Number(inputWeight);
  if (!Number.isFinite(input) || input < 0) return 0;
  const multiplier =
    typeof weightRuleOrMultiplier === "string"
      ? weightRuleOrMultiplier.includes("* 2")
        ? 2
        : 1
      : positiveMultiplier(weightRuleOrMultiplier);
  return roundOne(input * multiplier);
}

export function setVolume(weightKg, reps, multiplier = 1) {
  const weight = Number(weightKg);
  const repetitionCount = Number(reps);
  if (!Number.isFinite(weight) || !Number.isFinite(repetitionCount)) return 0;
  return roundOne(
    Math.max(0, weight) *
      Math.max(0, repetitionCount) *
      positiveMultiplier(multiplier)
  );
}

export function estimatedOneRepMax(weightKg, reps, options = {}) {
  const weight = Number(weightKg);
  const repetitionCount = Number(reps);
  const maximumRepetitions = Number(options.maximumRepetitions ?? 12);
  if (
    options.enabled === false ||
    !Number.isFinite(weight) ||
    !Number.isFinite(repetitionCount) ||
    !Number.isInteger(repetitionCount) ||
    weight <= 0 ||
    repetitionCount <= 0 ||
    !Number.isFinite(maximumRepetitions) ||
    repetitionCount > maximumRepetitions
  ) {
    return null;
  }
  if (repetitionCount === 1) return roundOne(weight);
  return roundOne(weight * (1 + repetitionCount / 30));
}

export function calculateSetMetrics(inputWeight, reps, profile = {}) {
  const input = Number(inputWeight);
  const repetitionCount = Number(reps);
  const displayMultiplier = positiveMultiplier(profile.displayMultiplier);
  const volumeMultiplier = positiveMultiplier(
    profile.volumeMultiplier,
    displayMultiplier
  );
  const e1rmMultiplier = positiveMultiplier(
    profile.e1rmMultiplier,
    displayMultiplier
  );

  return {
    weightEffectiveKg: effectiveWeight(input, displayMultiplier),
    volumeKg: setVolume(input, repetitionCount, volumeMultiplier),
    estimated1rmKg: estimatedOneRepMax(
      effectiveWeight(input, e1rmMultiplier),
      repetitionCount,
      {
        enabled: profile.e1rmEnabled !== false,
        maximumRepetitions: profile.e1rmMaximumRepetitions ?? 12
      }
    )
  };
}

export function sumVolume(sets) {
  return roundOne(
    sets.reduce((total, set) => total + (Number(set.volume_kg) || 0), 0)
  );
}
