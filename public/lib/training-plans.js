const prefix = "training_plan_v1_";
const planId = /^training_plan_v1_[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const exerciseId = /^ex_[a-z0-9_]+$/;

export function personalPlanId(uuid) {
  return prefix + uuid;
}

export function trainingPlanValue(name, exerciseIds) {
  const title = String(name || "").trim();
  if (!title || title.length > 100) throw new Error("Введи название от 1 до 100 символов.");
  const ids = [...new Set(exerciseIds)];
  if (!ids.length) throw new Error("Добавь хотя бы одно упражнение.");
  if (ids.some(id => typeof id !== "string" || !exerciseId.test(id))) throw new Error("В плане есть некорректное упражнение.");
  return { name: title, exercise_ids: ids };
}

export function personalTrainingPlans(settings) {
  const plans = [];
  for (const [id, value] of Object.entries(settings)) {
    if (!planId.test(id) || !value || typeof value.name !== "string" || !Array.isArray(value.exercise_ids)) continue;
    try {
      plans.push({ id, ...trainingPlanValue(value.name, value.exercise_ids), personal: true });
    } catch {
      // A damaged legacy setting must not hide other plans.
    }
  }
  return plans.sort((a, b) => a.name.localeCompare(b.name, "ru") || a.id.localeCompare(b.id));
}
