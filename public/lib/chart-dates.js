import { uiFormat, chartColor } from "./ui-language.js";
const TIMEZONE = "UTC";
const RANGE_EDGE = 86_400_000;
const CHART_UTC_OFFSET = 0;
const shortDate = uiFormat(Intl.DateTimeFormat, { day:"2-digit", month:"short", timeZone:TIMEZONE });
const shortDatedYear = uiFormat(Intl.DateTimeFormat, { day:"2-digit", month:"short", year:"numeric", timeZone:TIMEZONE });
const shortTime = uiFormat(Intl.DateTimeFormat, { hour:"2-digit", minute:"2-digit", timeZone:TIMEZONE });
const fullDate = uiFormat(Intl.DateTimeFormat, { day:"numeric", month:"long", year:"numeric", timeZone:TIMEZONE });

function dayStart(date) {
  return Date.parse(date + "T00:00:00Z");
}

export function chartTimestamp(point) {
  const time = /^\d{2}:\d{2}(?::\d{2})?$/.test(point.time) ? point.time : "00:00";
  const normalized = time.length === 5 ? time + ":00" : time;
  return Date.parse(point.date + "T" + normalized + "Z");
}

export function chartDateRange({startDate,endDate}) {
  const formatter = startDate.slice(0,4)===endDate.slice(0,4) ? shortDate : shortDatedYear;
  return formatter.format(dayStart(startDate)) + " — " + formatter.format(dayStart(endDate));
}

export function chartSessionLabels(points) {
  const timestamps=points.map(chartTimestamp);
  const counts=new Map();
  const positions=new Map();
  for(const time of timestamps) counts.set(time,(counts.get(time) || 0)+1);
  return points.map((point,index)=>{
    const time=timestamps[index];
    const position=(positions.get(time) || 0)+1;
    positions.set(time,position);
    const clock = point.time ? " · " + point.time : "";
    return fullDate.format(time) + clock + (counts.get(time)>1 ? " · №" + position : "");
  });
}

export function chartAxisDates(range) {
  const format = range.startDate.slice(0,4)===range.endDate.slice(0,4) ? shortDate : shortDatedYear;
  const min=dayStart(range.startDate);
  const max=dayStart(range.endDate)+RANGE_EDGE-1;
  return { min, max, format:value=>min+RANGE_EDGE>max ? shortTime.format(value) : format.format(value) };
}

export function chartSelectionRange(from, to) {
  if (!Number.isFinite(from) || !Number.isFinite(to)) return null;
  const dateAt = time => new Date(time + CHART_UTC_OFFSET).toISOString().slice(0, 10);
  const startDate = dateAt(Math.min(from, to));
  const endDate = dateAt(Math.max(from, to));
  return startDate !== endDate ? { startDate, endDate } : null;
}

// CSS pixels per observation. Only paint changes, never the series or hit targets.
export function chartInk(count, width, radius = 4) {
  const pitch = Math.max(1, width - 58) / Math.max(1, count);
  const crowded = count > 1 && pitch < 10;
  const dense = crowded && pitch < 3;
  return {
    pointRadius: dense ? 1.25 : crowded ? 2.25 : radius,
    pointBorderWidth: crowded ? 0 : 1,
    pointHitRadius: 10,
    borderWidth: dense ? 0.65 : crowded ? 1.25 : 3,
    borderColor: dense ? chartColor("rgba(255,181,71,.22)") : crowded ? chartColor("rgba(255,181,71,.62)") : chartColor("#ffb547"),
  };
}
