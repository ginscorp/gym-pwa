import { EXERCISE_DIRECTORY_ALIASES, EXERCISE_LIBRARY } from "./exercise-library.js";
import { catalogExerciseId } from "./training-config.js";

// Names and search aliases for the original cards. The keys belong to the workout history.
const names = {};

export function withExerciseNames(exercise) {
  const library = EXERCISE_LIBRARY.get(exercise.exercise_id);
  const labels = Object.hasOwn(names, exercise.exercise_id) ? names[exercise.exercise_id] : library && [library.en, library.ru];
  if (!labels) return exercise;
  const [exercise_name_en, exercise_name_ru] = labels;
  return {
    ...exercise, exercise_name_en, exercise_name_ru,
    ...(library ? { equipment_type: library.equipment } : {})
  };
}

export function catalogExerciseDisplay(exercise) {
  const id = catalogExerciseId(exercise.exercise_id);
  const { exercise_name_ru, exercise_name_en } = withExerciseNames({ ...exercise, exercise_id: id });
  return { ...exercise, exercise_name_ru, exercise_name_en };
}

const directorySynonyms = new Map();
for (const [oldId, directoryId] of EXERCISE_DIRECTORY_ALIASES) {
  const { exercise_name_ru, exercise_name_en } = withExerciseNames({ exercise_id: oldId });
  const synonyms = directorySynonyms.get(directoryId) || [];
  synonyms.push(exercise_name_ru, exercise_name_en, baseSearchAliases(oldId));
  directorySynonyms.set(directoryId, synonyms);
}

function baseSearchAliases(id) {
  return Object.hasOwn(names, id) ? names[id][2] : EXERCISE_LIBRARY.get(id)?.alias;
}

export function exerciseNameAliases(id) {
  const existing = baseSearchAliases(id);
  return [...new Set([existing, ...(directorySynonyms.get(id) || [])].filter(Boolean))].join(" · ");
}
