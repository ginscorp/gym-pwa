import { moscowEvent, normalizeTime, validCalendarDate } from "./entity-contract.js";

const text = value => String(value ?? "");
const compareText = (left, right) => left < right ? -1 : left === right ? 0 : 1;
const number = set => Number(set.set_number) || 0;

// Formatting a UTC instant in Moscow is expensive inside a sort comparator.
const localTimes = new WeakMap();
function localKey(set) {
  const utc = set.recorded_at_utc;
  const cached = localTimes.get(set);
  if (cached && cached.utc === utc) return cached.value;
  const instant = Date.parse(utc);
  if (Number.isFinite(instant)) {
    const value = moscowEvent(new Date(instant)).datetime;
    if (typeof utc === "string") localTimes.set(set, {utc,value});
    return value;
  }
  const [date, time] = text(set.local_datetime).split("T");
  return (set.local_date || date || "") + "T" + normalizeTime(set.local_time || time);
}

export function setIntervalSeconds(first, last) {
  const a = Date.parse(first.recorded_at_utc), b = Date.parse(last.recorded_at_utc);
  if (Number.isFinite(a) && Number.isFinite(b)) return (b-a)/1000;
  const [dayA, timeA] = localKey(first).split("T"), [dayB, timeB] = localKey(last).split("T");
  // Do not infer second precision from legacy HH:MM rows.
  if ((!Number.isFinite(a) && String(first.local_time ?? "").length !== 8) ||
      (!Number.isFinite(b) && String(last.local_time ?? "").length !== 8) || !timeA || !timeB) return null;
  const dates = validCalendarDate(dayA) && validCalendarDate(dayB);
  const difference = (Date.parse((dates ? dayB : "2000-01-01")+"T"+timeB+"Z") -
    Date.parse((dates ? dayA : "2000-01-01")+"T"+timeA+"Z")) / 1000;
  // Some old writers kept the start date on both ends of a night session.
  if (difference < 0 && timeA >= "23:30:00" && timeB <= "00:30:00" &&
      (!dates || dayA === dayB)) return difference + 86400;
  return difference;
}

export function compareRecordedSets(left, right) {
  return compareText(localKey(left), localKey(right)) ||
    compareText(text(left.recorded_at_utc).replace(/(?<!\.\d{3})Z$/, ".000Z") || "~",
      text(right.recorded_at_utc).replace(/(?<!\.\d{3})Z$/, ".000Z") || "~") ||
    compareText(text(left.exercise_id), text(right.exercise_id)) ||
    number(left) - number(right) ||
    compareText(text(left.set_id), text(right.set_id));
}

export function orderExerciseSets(sets) {
  const mixed = sets.some(set => set.exercise_id !== sets[0].exercise_id);
  const compare = mixed ? compareRecordedSets : (a, b) => number(a) - number(b) || compareRecordedSets(a, b);
  return [...sets].sort(compare);
}

export function numberedExerciseSets(sets, fullSeries = sets) {
  if (!fullSeries.some(set => set.exercise_id !== fullSeries[0].exercise_id)) {
    return orderExerciseSets(sets).map(set => ({ set, sequence: null }));
  }
  const sequence = new Map(orderExerciseSets(fullSeries).map((set, index) => [set.set_id, index + 1]));
  return [...sets].sort(compareRecordedSets).map(set => ({ set, sequence: sequence.get(set.set_id) ?? null }));
}
