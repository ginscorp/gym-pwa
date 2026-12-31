import { uiText } from "./ui-language.js";
const RPE_PATTERN = /^RPE\s+([0-9]+(?:[.,][0-9]+)?)\s*(?:·\s*)?/i;

export function exerciseNoteFromComment(comment) {
  return String(comment || "").replace(RPE_PATTERN, "").trim();
}

// An explicit empty string is a choice. Only a fresh form inherits a historical note.
export function suggestedExerciseNote(draft, lastInputs, currentSet, previousSet) {
  return draft?.notes ?? lastInputs?.notes ?? exerciseNoteFromComment((currentSet ?? previousSet)?.comment);
}

export function rpeFromComment(comment) {
  return String(comment || "").match(RPE_PATTERN)?.[1]?.replace(",", ".") || "";
}

export function combineSetComment(rpe, exerciseNote) {
  return [
    String(rpe || "").trim() ? `RPE ${String(rpe).trim()}` : "",
    String(exerciseNote || "").trim()
  ]
    .filter(Boolean)
    .join(" · ");
}

export function parseDecimalInput(value) {
  const normalized = String(value ?? "")
    .trim()
    .replace(/\s+/g, "")
    .replace(",", ".");
  if (!/^\d+(?:\.\d+)?$/.test(normalized)) return null;
  const number = Number(normalized);
  return Number.isFinite(number) ? number : null;
}

export function displayDecimalInput(value) {
  return String(value ?? "").replace(".", uiText(",", "."));
}

export function displaySetComment(comment) {
  return String(comment ?? "").replace(
    /^(RPE\s+)(\d+\.\d+)/i,
    (_, prefix, value) => prefix + displayDecimalInput(value)
  );
}

export function formatTimeSpent(seconds) {
  if (seconds == null || !Number.isFinite(Number(seconds))) return "—";
  const totalMinutes = Math.max(0, Math.round(Number(seconds) / 60));
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (!hours) return `${totalMinutes} ${uiText("мин", "min")}`;
  return minutes ? `${hours} ${uiText("ч", "hr")} ${minutes} ${uiText("мин", "min")}` : `${hours} ${uiText("ч", "hr")}`;
}
