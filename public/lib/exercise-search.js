import { EXERCISE_DIRECTORY_ALIASES } from "../config/exercise-library.js";
import { exerciseNameAliases } from "../config/exercise-names.js";
import { exerciseCatalogGroup, GROUP_ORDER } from "../config/training-config.js";
import { equipmentLabel } from "./presentation.js";

const muscleSearchNames = {
  "Грудь": "chest pectorals грудные",
  "Спина": "back lats широчайшие",
  "Плечи": "shoulders delts deltoids дельты",
  "Бицепс": "biceps",
  "Трицепс": "triceps",
  "Икры": "calves calf икроножные",
  "Пресс": "core abs abdominals живот",
  "Поясница": "lower back lumbar",
  "Ноги": "legs",
  "Квадрицепсы": "ноги нога ног legs quads quadriceps передняя поверхность бедра",
  "Задняя поверхность бедра": "ноги нога ног legs hamstrings бицепс бедра",
  "Приводящие мышцы бедра": "ноги нога ног legs adductors внутренняя поверхность бедра",
  "Отводящие мышцы бедра": "ноги нога ног legs abductors наружная поверхность бедра",
  "Передняя поверхность голени": "ноги нога ног legs tibialis anterior",
  "Ягодицы": "glutes gluteals ягодичные",
  "Предплечья": "forearms",
  "Руки": "arms",
  "Трапеции": "traps trapezius",
  "Шея": "neck",
  "Всё тело": "full body"
};

function normalize(value) {
  return String(value ?? "").normalize("NFKC").toLowerCase().replaceAll("ё", "е")
    .replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}

function tokens(...values) {
  return new Set(values.flatMap(value => normalize(value).split(" ").filter(Boolean)));
}

function matches(words, available) {
  return words.every(word => {
    if (available.has(word)) return true;
    if (word.length > 1) {
      for (const token of available) if (token.startsWith(word)) return true;
    }
    return false;
  });
}

export function buildExerciseIndex(exercises, { retain = new Set() } = {}) {
  const entries = exercises.filter(exercise => retain.has(exercise.exercise_id) || !EXERCISE_DIRECTORY_ALIASES.has(exercise.exercise_id))
    .map(exercise => {
      const group = exerciseCatalogGroup(exercise.exercise_id);
      const equipment = equipmentLabel(exercise.equipment_type);
      const names = [exercise.exercise_name_ru, exercise.exercise_name_en].map(normalize);
      const titleTokens = tokens(...names);
      const aliasTokens = tokens(exerciseNameAliases(exercise.exercise_id));
      const searchTokens = new Set([...titleTokens, ...aliasTokens, ...tokens(
        group, muscleSearchNames[group],
        equipment, exercise.equipment_type
      )]);
      return { exercise, group, equipment, names, titleTokens, aliasTokens, searchTokens };
    })
    .sort((a, b) => GROUP_ORDER.indexOf(a.group) - GROUP_ORDER.indexOf(b.group));
  const postings = new Map();
  for (const entry of entries) {
    for (const token of entry.searchTokens) {
      for (let length = Math.min(2, token.length); length <= token.length; length += 1) {
        const prefix = token.slice(0, length);
        if (!postings.has(prefix)) postings.set(prefix, new Set());
        postings.get(prefix).add(entry);
      }
    }
  }
  const groups = [...new Set(entries.map(entry => entry.group))];
  const equipment = [...new Set(entries.map(entry => entry.equipment))].sort((a, b) => a.localeCompare(b, "ru"));

  return {
    entries, groups, equipment,
    search(query, { group = "", equipment = "", include = () => true } = {}) {
      const normalized = normalize(query);
      const words = normalized ? [...new Set(normalized.split(" "))] : [];
      const eligible = entries.filter(entry => (!group || entry.group === group) &&
        (!equipment || entry.equipment === equipment) && include(entry.exercise.exercise_id));
      if (!words.length) return eligible;
      const matchingEntries = words.map(word => postings.get(word));
      if (matchingEntries.some(matches => !matches)) return [];
      return eligible.filter(entry => matchingEntries.every(matches => matches.has(entry)))
        .map(entry => {
          const { names, titleTokens, aliasTokens } = entry;
          const rank = names.includes(normalized) ? 0
            : names.some(name => ` ${name} `.includes(` ${normalized} `)) ? 1
            : words.every(word => titleTokens.has(word)) ? 2
            : matches(words, titleTokens) ? 3
            : matches(words, aliasTokens) ? 4 : 5;
          return { entry, rank };
        })
        .sort((a, b) => a.rank - b.rank)
        .map(result => result.entry);
    }
  };
}
