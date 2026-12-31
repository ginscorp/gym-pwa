import { uiText } from "./ui-language.js";
export function weekActivity(today, sessions) {
  const date = new Date(`${today}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() - (date.getUTCDay() + 6) % 7);
  return Array.from({ length: 7 }, (_, index) => {
    const day = new Date(date);
    day.setUTCDate(date.getUTCDate() + index);
    const localDate = day.toISOString().slice(0, 10);
    return {
      date: localDate,
      label: [uiText("Пн", "Mo"), uiText("Вт", "Tu"), uiText("Ср", "We"), uiText("Чт", "Th"), uiText("Пт", "Fr"), uiText("Сб", "Sa"), uiText("Вс", "Su")][index],
      day: day.getUTCDate(),
      today: localDate === today,
      future: localDate > today,
      sessions: sessions.filter((session) => session.local_date === localDate)
    };
  });
}

export function journalSessions(sessions, range, activeSessionId) {
  return sessions
    .filter((session) => session.session_id !== activeSessionId &&
      session.local_date >= range.startDate && session.local_date <= range.endDate)
    .sort((a, b) => b.local_date.localeCompare(a.local_date) ||
      b.local_start_time.localeCompare(a.local_start_time));
}

export function weekDayHref(day) {
  return day.future ? null : calendarHref(day.date);
}

export function calendarHref(date) {
  return date ? `#/progress/calendar/${encodeURIComponent(date)}` : "#/progress/calendar";
}

export function calendarMonthRanges(today) {
  const currentStart = `${today.slice(0, 7)}-01`;
  const previousEnd = new Date(`${currentStart}T12:00:00Z`);
  previousEnd.setUTCDate(0);
  const previousEndDate = previousEnd.toISOString().slice(0, 10);
  return {
    current: { startDate: currentStart, endDate: today },
    previous: {
      startDate: `${previousEndDate.slice(0, 7)}-01`,
      endDate: previousEndDate
    }
  };
}

export function equipmentLabel(value) {
  return ({
    plate_loaded: "Рычажный тренажёр", selectorized: "Блочный тренажёр",
    cable: "Блочная станция", dumbbell: "Гантели", dumbbells: "Гантели", free_weight: "Свободные веса",
    bodyweight: "Собственный вес", smith_machine: "Тренажёр Смита",
    machine: "Тренажёр", other: "Другое оборудование", unknown: "Оборудование не указано",
    barbell: "Штанга", ez_bar: "EZ-гриф", trap_bar: "Трэп-гриф", kettlebell: "Гири",
    bands: "Резинки", exercise_ball: "Фитбол", medicine_ball: "Медбол",
    ab_wheel: "Ролик для пресса", landmine: "Лэндмайн", suspension: "Подвесные петли",
    weight_plate: "Диск", flex_bar: "Гибкий гриф"
  })[value] || "Оборудование не указано";
}

export function displayHistoricalSessionNote(note) {
  // Imported notes also appear in previously saved report snapshots. Change the display only.
  return String(note ?? "")
    .replace(/^Архив Fitness Point (?=\d{4}–\d{4} · )/, "История тренировок ")
    .replace(/^Fitness Point(?= · (?:полный|частичный) перенос · )/, "История тренировок");
}
