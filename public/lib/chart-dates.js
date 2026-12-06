const TIMEZONE = "UTC";
const RANGE_EDGE = 86_400_000;
const CHART_UTC_OFFSET = 3 * 3_600_000;
const shortDate = new Intl.DateTimeFormat("ru-RU", { day:"2-digit", month:"short", timeZone:TIMEZONE });
const shortDatedYear = new Intl.DateTimeFormat("ru-RU", { day:"2-digit", month:"short", year:"numeric", timeZone:TIMEZONE });
const shortTime = new Intl.DateTimeFormat("ru-RU", { hour:"2-digit", minute:"2-digit", timeZone:TIMEZONE });
const fullDate = new Intl.DateTimeFormat("ru-RU", { day:"numeric", month:"long", year:"numeric", timeZone:TIMEZONE });

function dayStart(date) {
  return Date.parse(date + "T00:00:00+03:00");
}

export function chartTimestamp(point) {
  const time = /^\d{2}:\d{2}(?::\d{2})?$/.test(point.time) ? point.time : "00:00";
  const normalized = time.length === 5 ? time + ":00" : time;
  return Date.parse(point.date + "T" + normalized + "+03:00");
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
