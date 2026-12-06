export const CATALOG_PROTOCOL = "2";
const entries = [
  [
    "ex_demo_squat",
    "Goblet squat",
    "Присед с гантелью",
    "Ноги",
    "dumbbell"
  ],
  [
    "ex_demo_row",
    "Dumbbell row",
    "Тяга гантели",
    "Спина",
    "dumbbell"
  ],
  [
    "ex_demo_press",
    "Dumbbell floor press",
    "Жим гантелей лёжа на полу",
    "Грудь",
    "dumbbell"
  ],
  [
    "ex_demo_raise",
    "Dumbbell lateral raise",
    "Подъём гантелей в стороны",
    "Плечи",
    "dumbbell"
  ],
  [
    "ex_demo_pushup",
    "Push-up",
    "Отжимание",
    "Грудь",
    "bodyweight"
  ]
];
export const EXERCISE_LIBRARY = new Map(entries.map(([id,en,ru,group,equipment]) => [id, {en,ru,group,equipment}]));
export const EXERCISES_WITH_LOAD_MODES = new Set();
export const EXERCISE_DIRECTORY_ALIASES = new Map();
export const exerciseDirectoryId = id => id;
