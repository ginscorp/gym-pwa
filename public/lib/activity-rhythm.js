import { uiText, uiFormat } from "./ui-language.js";
import { activityLevel, daysInclusive, inDateRange } from "./analytics.js";
import { isFitnessCardio } from "./fitness-journal.js";
import { isLegacyFitnessPoint } from "./working-sets.js";
import { calendarHref } from "./presentation.js";

const DAY = 86400000;
const midnight = day => Date.parse(day + "T00:00:00Z");
const dateKey = time => new Date(time).toISOString().slice(0, 10);
const newDay = date => ({ date, workouts: 0, strength: 0, cardio: 0 });
const active = day => day.workouts > 0 || day.strength > 0 || day.cardio > 0;

export function rhythmRecords(data, historical) {
  const days = new Map();
  const sources = new Map();
  const sessions = new Map();
  const getDay = date => {
    if (!days.has(date)) days.set(date, newDay(date));
    return days.get(date);
  };
  const mark = (source, date) => {
    const previous = sources.get(source);
    sources.set(source, previous ? {
      startDate: date < previous.startDate ? date : previous.startDate,
      endDate: date > previous.endDate ? date : previous.endDate,
    } : { startDate: date, endDate: date });
  };
  for (const session of data.sessions) {
    if (sessions.has(session.session_id)) continue;
    sessions.set(session.session_id, session.local_date);
    getDay(session.local_date).workouts++;
    mark(isLegacyFitnessPoint(session) ? "legacy" : "journal", session.local_date);
  }
  for (const set of data.sets) {
    const sessionDay = sessions.get(set.session_id);
    if (!set.pending_delete && sessionDay) getDay(sessionDay).strength++;
  }
  const seen = new Set();
  for (const row of historical) {
    if (seen.has(row.id) || (row.sessionId && sessions.get(row.sessionId) !== row.day)) continue;
    seen.add(row.id);
    getDay(row.day)[isFitnessCardio(row) ? "cardio" : "strength"]++;
    mark(row.source === "legacy" ? "legacy" : "journal", row.day);
  }
  return { days, sourceRanges: [...sources.values()] };
}

function totals(days) {
  return days.reduce((sum, day) => ({
    activeDays: sum.activeDays + Number(active(day)),
    workouts: sum.workouts + day.workouts,
    strength: sum.strength + day.strength,
    cardio: sum.cardio + day.cardio,
  }), { activeDays: 0, workouts: 0, strength: 0, cardio: 0 });
}

function monthBounds(month) {
  const date = new Date(month + "-01T00:00:00Z");
  date.setUTCMonth(date.getUTCMonth() + 1);
  return { startDate: month + "-01", endDate: dateKey(+date - DAY), next: dateKey(+date).slice(0, 7) };
}

export function rhythmCalendar(records, range, selection) {
  const { days: byDate, sourceRanges } = records;
  const selected = [...byDate.values()].filter(day => inDateRange(day.date, range));
  const first = Number(range.startDate.slice(0,4));
  const last = Number(range.endDate.slice(0,4));
  const long = daysInclusive(range.startDate, range.endDate) > 366;
  const years = long ? Array.from({length:last-first+1}, (_,i)=>{
    const year = String(last-i).padStart(4, "0");
    return { year, ...totals(selected.filter(day => day.date.startsWith(year))) };
  }) : [];
  const year = years.find(y => y.year === selection.year);
  if (long && !year) return { years, long, totals: totals(selected) };
  const scope = year ? {
    startDate: year.year === range.startDate.slice(0,4) ? range.startDate : year.year + "-01-01",
    endDate: year.year === range.endDate.slice(0,4) ? range.endDate : year.year + "-12-31",
  } : range;
  const entries = selected.filter(day => inDateRange(day.date, scope));
  if (year && !year.activeDays) return { years, year, long, totals: totals(entries), months: [] };

  const months = [];
  for (let key = scope.startDate.slice(0,7); key <= scope.endDate.slice(0,7); key = monthBounds(key).next) {
    months.push({ key, ...totals(entries.filter(day => day.date.startsWith(key))) });
  }
  const month = months.find(entry => entry.key === selection.month) ??
    months.findLast(entry => entry.activeDays) ?? months.at(-1);
  const bounds = monthBounds(month.key);
  const startDate = scope.startDate > bounds.startDate ? scope.startDate : bounds.startDate;
  const endDate = scope.endDate < bounds.endDate ? scope.endDate : bounds.endDate;
  const calendar = [];
  for (let stamp = midnight(startDate); stamp <= midnight(endDate); stamp += DAY) {
    const date = dateKey(stamp);
    calendar.push({...newDay(date), ...byDate.get(date), covered: sourceRanges.some(span => inDateRange(date, span))});
  }
  return {
    years, year, long, months, month, calendar, totals: totals(entries),
    firstWeekday: (new Date(midnight(startDate)).getUTCDay()+6)%7,
    maximumStrength: Math.max(0, ...entries.map(day=>day.strength)),
  };
}

export function activityMonth(records, today, requested = "") {
  const current = today.slice(0, 7);
  const earliest = records.sourceRanges.reduce((start, source) =>
    source.startDate < start ? source.startDate : start, today).slice(0, 7);
  const requestedMonth = /^(\d{4}-(?:0[1-9]|1[0-2]))(?:-\d{2})?$/.exec(requested)?.[1];
  const month = requestedMonth && requestedMonth <= current ? requestedMonth : current;
  const bounds = monthBounds(month);
  const model = rhythmCalendar(records, bounds, {});
  const selected = model.calendar.find(day => day.date === requested && day.date <= today)
    ?? model.calendar.findLast(day => day.date <= today && active(day))
    ?? model.calendar.find(day => day.date === today)
    ?? model.calendar[0];
  return {
    ...model, selected,
    previous: month > earliest ? dateKey(midnight(bounds.startDate) - DAY).slice(0, 7) : null,
    next: month < current ? bounds.next : null,
  };
}

const shortMonth = uiFormat(Intl.DateTimeFormat, { month:"short", timeZone:"UTC" });

export function rhythmMarkup(model, selectedDay, {formatNumber, formatDate, formatMonth, escapeHtml}) {
  const stats = model.totals;
  const countLabels = day => [
    `${uiText("Тренировки", "Workouts")}: ${formatNumber(day.workouts)}`,
    `${uiText("Силовые подходы", "Strength sets")}: ${formatNumber(day.strength)}`,
    ...(day.cardio ? [`${uiText("Кардио", "Cardio")}: ${formatNumber(day.cardio)}`] : []),
  ].join(" · ");
  const dateLink = date => "#/day/" + date + "/activity";
  const calendarTarget = model.calendar?.some(day => day.date === selectedDay) ? selectedDay : model.month?.key;
  const dayRows = (model.calendar ?? []).filter(active).reverse();
  const list = items => `<ul class="rhythm-entries">${items.map(day=>`<li>
    <a data-activity-day="${day.date}" href="${dateLink(day.date)}">
      <strong>${formatDate(day.date,true)}</strong><span>${countLabels(day)}</span>
    </a></li>`).join("")}</ul>`;
  const entries = dayRows.length ? `<section class="rhythm-month-days" aria-label="${uiText("Активные дни выбранного месяца", "Active days this month")}">
    <h3>${uiText("Дни месяца", "Days of the month")}</h3>${list(dayRows.slice(0,6))}
    ${dayRows.length > 6 ? `<details><summary>${uiText("Ещё", "More")} ${dayRows.length-6}</summary>${list(dayRows.slice(6))}</details>` : ""}
  </section>` : "";
  return `<section class="analytics-card card activity-rhythm" id="activity-rhythm" aria-labelledby="activity-title">
    <div class="section-heading"><div><p class="eyebrow">${uiText("Ритм", "Rhythm")}</p><h2 id="activity-title" tabindex="-1">${uiText("Активность", "Activity")}</h2></div>
      <a class="text-link" href="${calendarHref(calendarTarget)}">${uiText("Календарь", "Calendar")}</a>
    </div>
    ${model.year ? `<div class="section-heading"><h3 class="rhythm-year-title">${model.year.year}</h3><button type="button" class="button secondary" data-activity-overview>${uiText("Все годы", "All years")}</button></div>` : ""}
    ${stats.activeDays ? uiText("<p class=\"small subtle rhythm-source-note\">Все записи журнала за период</p>", "<p class=\"small subtle rhythm-source-note\">All journal entries in this period</p>") : ""}
    ${stats.activeDays ? `<dl class="rhythm-totals">
      <div><dt>${uiText("Активные дни", "Active days")}</dt><dd data-rhythm-total="days">${formatNumber(stats.activeDays)}</dd></div>
      <div><dt>${uiText("Тренировки", "Workouts")}</dt><dd data-rhythm-total="workouts">${formatNumber(stats.workouts)}</dd></div>
      <div><dt>${uiText("Силовые подходы", "Strength sets")}</dt><dd data-rhythm-total="strength">${formatNumber(stats.strength)}</dd></div>
      ${stats.cardio ? `<div><dt>${uiText("Кардио", "Cardio")}</dt><dd data-rhythm-total="cardio">${formatNumber(stats.cardio)}</dd></div>` : ""}
    </dl>` : ""}
    ${model.long && !model.year ? `<div class="rhythm-years" aria-label="${uiText("Активность по годам", "Yearly activity")}">${model.years.map(year=>`
      <button type="button" class="rhythm-picker" data-activity-year="${year.year}">
        <strong>${year.year}</strong><span>${year.activeDays ? `${uiText("Активных дней", "Active days")}: ${formatNumber(year.activeDays)}` : uiText("Нет записей", "No entries")}</span></button>`).join("")}
    </div>` : model.month ? `
      ${model.months.length > 1 ? `<div class="rhythm-months" aria-label="${uiText("Месяцы", "Months")}">${model.months.map(month=>`
        <button type="button" class="rhythm-picker" data-activity-month="${month.key}" aria-pressed="${month === model.month}" aria-label="${escapeHtml(formatMonth(month.key))} · ${month.activeDays ? `${uiText("Активные дни", "Active days")}: ${month.activeDays}` : uiText("Нет записей", "No entries")}">
          <strong>${escapeHtml(shortMonth.format(midnight(month.key+"-01")))}${model.year ? "" : ` ’${month.key.slice(2,4)}`}</strong><span>${month.activeDays || uiText("Нет записей", "No entries")}</span>
        </button>`).join("")}</div>` : ""}
      <div class="rhythm-calendar" data-rhythm-month="${model.month.key}">
      <h3>${formatMonth(model.month.key)}</h3>
      <div class="rhythm-day-grid" aria-label="${uiText("Календарь выбранного месяца", "Calendar for the selected month")}">
        ${[uiText("Пн", "Mo"),uiText("Вт", "Tu"),uiText("Ср", "We"),uiText("Чт", "Th"),uiText("Пт", "Fr"),uiText("Сб", "Sa"),uiText("Вс", "Su")].map(label=>`<span class="rhythm-weekday" aria-hidden="true">${label}</span>`).join("")}
        ${'<span aria-hidden="true"></span>'.repeat(model.firstWeekday)}
        ${model.calendar.map(day => {
          const number = Number(day.date.slice(-2));
          const label = `${formatDate(day.date)} · ${active(day) ? countLabels(day) : uiText("Нет записей", "No entries")}`;
          return active(day) ? `<a class="rhythm-date level-${activityLevel(day.strength, model.maximumStrength)}" data-activity-day="${day.date}" href="${dateLink(day.date)}" aria-label="${escapeHtml(label)}"${selectedDay===day.date ? ' aria-current="true"' : ""}${day.cardio ? ' data-rhythm-cardio' : ""}>${number}</a>` :
            `<span class="rhythm-date inactive${day.covered ? "" : " no-source"}" title="${escapeHtml(label)}">${number}</span>`;
        }).join("")}
      </div>
      <p class="rhythm-legend"><span>${uiText("Цвет · число силовых подходов в день", "Colour · daily strength sets")}</span><span><i class="activity-cell level-1"></i> ${uiText("меньше", "fewer")}</span><span><i class="activity-cell level-4"></i> ${uiText("больше", "more")}</span>${stats.cardio ? uiText("<span><i class=\"rhythm-cardio-mark\" aria-hidden=\"true\"></i> кардио</span>", "<span><i class=\"rhythm-cardio-mark\" aria-hidden=\"true\"></i> cardio</span>") : ""}
        ${model.calendar.some(day=>!day.covered) ? uiText("<span><i class=\"rhythm-no-source-mark\" aria-hidden=\"true\"></i> Нет записей</span>", "<span><i class=\"rhythm-no-source-mark\" aria-hidden=\"true\"></i> No entries</span>") : ""}</p>
      ${model.month.activeDays ? entries : uiText("<p class=\"small subtle\" data-rhythm-empty>Нет записей</p>", "<p class=\"small subtle\" data-rhythm-empty>No entries</p>")}
      </div>` : uiText("<p class=\"empty-state compact\" data-rhythm-empty>Нет записей</p>", "<p class=\"empty-state compact\" data-rhythm-empty>No entries</p>")}
  </section>`;
}
