const uuidSource = "[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}";
export const UUID = new RegExp(`^${uuidSource}$`);
export const SESSION_ID = new RegExp(`^ses_(?:\\d{8}_\\d{3}|${uuidSource})$`);
export const SET_ID = new RegExp(`^set_(?:\\d{8}_\\d{3}_\\d{3}|${uuidSource})$`);
export const LEGACY_SESSION = /^ses_\d{8}_\d{3}$/;
export const LEGACY_SET = /^set_\d{8}_\d{3}_\d{3}$/;
export const ENTITIES = Object.freeze({
  session: { store: "sessions", table: "sessions", key: "session_id", pattern: SESSION_ID },
  set: { store: "sets", table: "workout_sets", key: "set_id", pattern: SET_ID },
  setting: { store: "settings", table: "app_settings", key: "key", pattern: /^[^\x00]{1,200}$/ }
});

export function uuid() {
  if (globalThis.crypto.randomUUID) return globalThis.crypto.randomUUID();
  const bytes = globalThis.crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 15) | 64;
  bytes[8] = (bytes[8] & 63) | 128;
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join("-");
}

export function normalizeTime(value) {
  if (typeof value !== "string" || !/^(?:[01][0-9]|2[0-3]):[0-5][0-9](?::[0-5][0-9])?$/.test(value)) return "";
  return value.length === 5 ? value + ":00" : value;
}

export function validCalendarDate(value) {
  return typeof value === "string" && /^\d{4}-\d\d-\d\d$/.test(value) &&
    Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0,10) === value;
}

const moscowClock = new Intl.DateTimeFormat("en-CA", {
  year:"numeric", month:"2-digit", day:"2-digit",
  hour:"2-digit", minute:"2-digit", second:"2-digit", hourCycle:"h23"
});
export function moscowEvent(instant = new Date()) {
  const p = Object.fromEntries(moscowClock.formatToParts(instant).map(({type,value})=>[type,value]));
  const date = p.year + "-" + p.month + "-" + p.day;
  const time = p.hour + ":" + p.minute + ":" + p.second;
  return { date, time, datetime:date+"T"+time, utc:instant.toISOString() };
}

export function validEventTime({local_date,local_time,local_datetime,recorded_at_utc}) {
  const time = normalizeTime(local_time);
  if (!validCalendarDate(local_date) || !time || local_datetime !== local_date+"T"+time) return false;
  if (recorded_at_utc == null) return true;
  if (typeof recorded_at_utc !== "string" ||
      !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(recorded_at_utc)) return false;
  const date = new Date(recorded_at_utc);
  return Number.isFinite(+date) && date.toISOString() === recorded_at_utc.replace(/(?<!\.\d{3})Z$/, ".000Z") &&
    moscowEvent(date).datetime === local_datetime;
}

export function timeKey(row) {
  return [row?.local_date ?? row?.date ?? "", normalizeTime(row?.local_start_time ?? row?.time), row?.session_id ?? ""];
}
export function compareTime(a, b) {
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] < b[i] ? -1 : 1;
  return 0;
}
export function compareSessions(a, b) {
  return compareTime(timeKey(a), timeKey(b));
}
export function encodeHistoryKey(key) {
  return "h2_" + btoa(JSON.stringify([2, ...key])).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}
export function decodeHistoryKey(value) {
  if (typeof value !== "string" || !/^h2_[\w-]{4,252}$/.test(value)) throw new Error("Неверный курсор истории");
  const [ver, date, time, id, ...extra] = JSON.parse(atob(value.slice(3).replaceAll("-", "+").replaceAll("_", "/")));
  if (extra.length || ver !== 2 || typeof date !== "string" || typeof time !== "string" ||
      !validCalendarDate(date) ||
      !/^([01]\d|2[0-3]):[0-5]\d:[0-5]\d$/.test(time) || typeof id !== "string" || !SESSION_ID.test(id)) {
    throw new Error("Неверный курсор истории");
  }
  return [date, time, id];
}

export function canonicalJson(value) {
  if (Array.isArray(value)) return "[" + value.map(canonicalJson).join(",") + "]";
  if (value && typeof value === "object") return "{" + Object.keys(value).sort()
    .map((key) => JSON.stringify(key) + ":" + canonicalJson(value[key])).join(",") + "}";
  return JSON.stringify(value);
}
export function wireOperation(row) {
  const { op_id, entity, entity_id, action, base_rev, payload } = row;
  return { op_id, entity, entity_id, action, base_rev, payload };
}
export function keyOf(entity, id) { return `${entity}:${id}`; }
