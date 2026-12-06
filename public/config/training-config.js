import { EXERCISE_LIBRARY, exerciseDirectoryId } from "./exercise-library.js";

export const CLEAN_BASELINE = Object.freeze({ sessions: 0, sets: 0, exercises: 5 });

const DEFAULT_METRIC_PROFILE = Object.freeze({
  displayMultiplier: 1,
  volumeMultiplier: 1,
  e1rmMultiplier: 1,
  e1rmEnabled: true,
  e1rmMaximumRepetitions: 12,
  e1rmBasisLabel: ""
});

const EXERCISE_METRIC_OVERRIDES = Object.freeze({});

export function exerciseMetricProfile(exerciseId) {
  const libraryExercise = EXERCISE_LIBRARY.get(exerciseId);
  const noStrengthEstimate = libraryExercise && ["bodyweight", "suspension", "bands", "ab_wheel", "exercise_ball", "medicine_ball", "flex_bar", "other"].includes(libraryExercise.equipment);
  return {
    ...DEFAULT_METRIC_PROFILE,
    ...(noStrengthEstimate ? { e1rmEnabled: false } : {}),
    ...(EXERCISE_METRIC_OVERRIDES[exerciseId] || {})
  };
}

// An earlier record keeps its own weight convention. A copied value must fit the target field.
export function exerciseInputWeightFor(set, targetId) {
  const target = exerciseMetricProfile(targetId).displayMultiplier;
  if (!Number.isFinite(set.weight_input_kg)) return Number(set.weight_effective_kg ?? set.weight_kg) / target;
  return set.weight_input_kg * exerciseMetricProfile(set.exercise_id || targetId).displayMultiplier / target;
}

export const EXERCISE_CONFIG = Object.freeze({});

export const GROUP_ORDER = Object.freeze([
  "Грудь",
  "Спина",
  "Плечи",
  "Бицепс",
  "Трицепс",
  "Икры",
  "Пресс",
  "Поясница",
  "Ноги",
  "Квадрицепсы",
  "Задняя поверхность бедра",
  "Приводящие мышцы бедра",
  "Отводящие мышцы бедра",
  "Передняя поверхность голени",
  "Ягодицы",
  "Предплечья",
  "Руки",
  "Трапеции",
  "Шея",
  "Всё тело",
  "Без группы"
]);

export const TRAINING_TEMPLATES = Object.freeze([
  { id: "training_1", name: "Пример: всё тело", description: "Демонстрационный шаблон для знакомства с журналом",
    exercise_ids: ["ex_demo_squat", "ex_demo_row", "ex_demo_press"] }
]);

export function canonicalExerciseId(exerciseId) { return exerciseId; }

export function catalogExerciseId(exerciseId) {
  return exerciseDirectoryId(canonicalExerciseId(exerciseId));
}

// Only verified equivalents can share load history. Directory redirects also help search.
export const STATISTICS_EXERCISE_ALIASES = Object.freeze({});

export function statisticsExerciseId(id) {
  return Object.hasOwn(STATISTICS_EXERCISE_ALIASES, id) ? STATISTICS_EXERCISE_ALIASES[id] : id;
}

export function statisticsExerciseIds(ids) {
  return [...new Set(ids.map(statisticsExerciseId))];
}

export function catalogExerciseIds(ids) {
  return [...new Set(ids.map(catalogExerciseId))];
}

const localPreviewExercises = Object.freeze({});

export function exerciseConfig(exerciseId) {
  if (Object.hasOwn(localPreviewExercises, exerciseId)) return localPreviewExercises[exerciseId];
  const libraryExercise = EXERCISE_LIBRARY.get(exerciseId);
  return (
    EXERCISE_CONFIG[canonicalExerciseId(exerciseId)] || {
      group: libraryExercise?.group || "Без группы",
      movement_pattern: null,
      ...(libraryExercise ? { weight_input_label: ["bodyweight", "suspension"].includes(libraryExercise.equipment) ? "Доп. вес, кг" : "Рабочий вес, кг" } : {}),
      default_rest_seconds: 120,
      sort_order: 999,
      exercise_image_path: null
    }
  );
}

export function exerciseCatalogGroup(exerciseId) {
  exerciseId = catalogExerciseId(exerciseId);
  const group = exerciseConfig(exerciseId).group;
  if (group !== "Ноги") return group;
  if (exerciseId === "ex_leg_curl_technogym") return "Задняя поверхность бедра";
  return EXERCISE_CONFIG[exerciseId] ? "Квадрицепсы" : group;
}

export function compareExercises(left, right) {
  const leftConfig = exerciseConfig(left.exercise_id);
  const rightConfig = exerciseConfig(right.exercise_id);
  const groupDifference =
    GROUP_ORDER.indexOf(leftConfig.group) - GROUP_ORDER.indexOf(rightConfig.group);
  if (groupDifference !== 0) return groupDifference;
  if (leftConfig.sort_order !== rightConfig.sort_order) {
    return leftConfig.sort_order - rightConfig.sort_order;
  }
  return left.exercise_name_ru.localeCompare(right.exercise_name_ru, "ru");
}

export function groupExercises(exercises) {
  const groups = new Map();
  for (const exercise of [...exercises].sort(compareExercises)) {
    const group = exerciseConfig(exercise.exercise_id).group;
    if (!groups.has(group)) groups.set(group, []);
    groups.get(group).push(exercise);
  }
  return groups;
}
