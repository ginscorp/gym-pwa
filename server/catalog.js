import { createHash } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { EXERCISE_LIBRARY } from "../public/config/exercise-library.js";
import { canonicalJson } from "../public/lib/entity-contract.js";

const groups = {
  Грудь:"Chest", Спина:"Back", Плечи:"Shoulders", Бицепс:"Biceps", Трицепс:"Triceps",
  Икры:"Calves", Пресс:"Core", Поясница:"Back", Ноги:"Legs", Ягодичные:"Glutes",
  Ягодицы:"Glutes", Предплечья:"Forearms", Трапеции:"Traps", Квадрицепсы:"Quads",
  "Задняя поверхность бедра":"Hamstrings", "Приводящие мышцы бедра":"Adductors",
  "Отводящие мышцы бедра":"Abductors", "Передняя поверхность голени":"Tibialis",
  "Всё тело":"Full Body", Шея:"Neck", Руки:"Arms"
};

const rule = "weight_effective_kg = weight_input_kg";
const library = [...EXERCISE_LIBRARY].sort(([a], [b]) => a.localeCompare(b)).map(([id, entry]) => {
  const group = groups[entry.group];
  if (!group) throw new Error("No muscle group for " + id);
  return [id, entry.en, entry.ru, group, entry.equipment, null, rule, 1];
});
export const catalogDigest = createHash("sha256").update(canonicalJson(library)).digest("hex");

export function migrateExerciseCatalog(filename, { apply = false, confirm } = {}) {
  if (apply && confirm !== catalogDigest) throw new Error("The exact catalog SHA-256 is required for --apply");
  const db = new DatabaseSync(filename, { readOnly: !apply });
  try {
    db.exec("PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 3000");
    db.exec(apply ? "BEGIN IMMEDIATE" : "BEGIN");
    try {
      const rows = db.prepare("SELECT exercise_id, weight_rule, equipment_type, is_active FROM exercises").all();
      const existing = new Map(rows.map(row => [row.exercise_id, row]));
      const missing = library.filter(([id]) => !existing.has(id));
      const conflicts = library.filter(([id, , , , equipment]) => {
        const row = existing.get(id);
        return row && (row.weight_rule !== rule || row.equipment_type !== equipment || row.is_active !== 1);
      }).map(([id]) => id);
      if (apply && conflicts.length) throw new Error("Conflicting catalog IDs: " + conflicts.join(", "));
      if (apply) {
        const insert = db.prepare(`
          INSERT INTO exercises
          (exercise_id, exercise_name_en, exercise_name_ru, muscle_group, equipment_type, default_variant, weight_rule, is_active)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        `);
        for (const row of missing) insert.run(...row);
      }
      db.exec("COMMIT");
      return { catalogSha256: catalogDigest, total: library.length, missing: missing.length, inserted: apply ? missing.length : 0, conflicts };
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  } finally {
    db.close();
  }
}
