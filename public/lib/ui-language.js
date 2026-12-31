// Interface copy only. Never translate user input, persisted values or search keys.
export const inEnglish = () => globalThis.document?.documentElement?.lang === 'en';
export const uiText = (ru, en) => inEnglish() ? en : ru;
export const uiLocale = () => uiText('ru-RU', 'en-GB');
export function uiFormat(Type, options = {}) {
  const values = new Map();
  return {format(value) {
    const locale = uiLocale();
    if (!values.has(locale)) values.set(locale, new Type(locale, options));
    return values.get(locale).format(value);
  }};
}
export const uiExercise = entry => inEnglish() && entry?.exercise_name_en || entry?.exercise_name_ru;
export const uiTitle = plan => plan?.personal ? plan.name : uiLabel(plan?.name);
const labels = {
  "Рабочий вес, кг": "Working weight, kg",
  "Пример: всё тело": "Full-body example",
  "Демонстрационный шаблон для знакомства с журналом": "Sample template to try the workout journal",
  "Без группы": "Uncategorised",
  "Общий вес на оба рычага, кг": "Total for both levers, kg",
  "Вес одной гантели, кг": "Per dumbbell, kg",
  "Доп. вес, кг": "Added weight, kg",
  "Вес, кг": "Weight, kg",
  "Воскресенье": "Sunday",
  "Вторник": "Tuesday",
  "Четверг": "Thursday",
  "Грудь, бицепс, спина, плечи, трицепс, икры, пресс и ноги": "Chest, biceps, back, shoulders, triceps, calves, abs and legs",
  "Грудь, бицепс, спина, плечи, трицепс и ноги": "Chest, biceps, back, shoulders, triceps and legs",
  "без учёта массы тела": "excluding body weight",
  "после классификации упражнения": "after exercise classification",
  "Повтор тренировки": "Repeat workout",
  "Продолжение тренировки": "Resumed workout",
  "без веса": "unweighted",
  "Другое": "Other",
  "Грудные": "Chest",
  "Грудь": "Chest",
  "Спина": "Back",
  "Плечи": "Shoulders",
  "Руки": "Arms",
  "Бицепс": "Biceps",
  "Трицепс": "Triceps",
  "Ноги": "Legs",
  "Икры": "Calves",
  "Ягодицы": "Glutes",
  "Предплечья": "Forearms",
  "Трапеции": "Traps",
  "Квадрицепсы": "Quads",
  "Задняя поверхность бедра": "Hamstrings",
  "Приводящие мышцы бедра": "Hip adductors",
  "Отводящие мышцы бедра": "Hip abductors",
  "Передняя поверхность голени": "Shins",
  "Всё тело": "Full body",
  "Шея": "Neck",
  "Кор": "Core",
  "Задняя цепь": "Posterior chain",
  "Пресс": "Abs",
  "Поясница": "Lower back",
  "Свободная тренировка": "Free workout",
  "Тренировка": "Workout",
  "на гантель": "per dumbbell",
  "на сторону": "per side",
  "на ногу": "per leg",
  "суммарно": "total",
  "Рычажный тренажёр": "Plate-loaded machine",
  "Блочный тренажёр": "Weight stack machine",
  "Блочная станция": "Cable station",
  "Гантели": "Dumbbells",
  "Свободные веса": "Free weights",
  "Собственный вес": "Body weight",
  "Тренажёр Смита": "Smith machine",
  "Тренажёр": "Machine",
  "Другое оборудование": "Other equipment",
  "Оборудование не указано": "Equipment unknown",
  "Штанга": "Barbell",
  "EZ-гриф": "EZ bar",
  "Трэп-гриф": "Trap bar",
  "Гири": "Kettlebells",
  "Резинки": "Bands",
  "Фитбол": "Exercise ball",
  "Медбол": "Medicine ball",
  "Ролик для пресса": "Ab wheel",
  "Лэндмайн": "Landmine",
  "Подвесные петли": "Suspension trainer",
  "Диск": "Weight plate",
  "Гибкий гриф": "Flex bar",
  "История тренировок": "Workout history",
  "Итоги тренировки": "Workout summary",
  "Итоги недели": "Weekly summary",
  "Итоги периода": "Period summary",
  "Этот месяц": "This month",
  "Итоги месяца": "Monthly summary",
  "Горизонтальный велотренажёр": "Recumbent bike",
  "Плавание": "Swimming",
  "Эллиптический тренажёр": "Elliptical",
  "Требует подтверждения упражнения и оборудования": "Exercise and equipment need verification",
  "Требует подтверждения границ тренировки": "Workout boundaries need verification",
  "Требует разбора исходной пометки": "Review the source note",
  "Требует подтверждения соответствия или учёта веса": "Exercise match or weight basis needs verification",
  "В источнике есть явная отметка об исключении": "Marked for exclusion in the source",
  "Введи название от 1 до 100 символов.": "Enter a name between 1 and 100 characters.",
  "Добавь хотя бы одно упражнение.": "Add at least one exercise.",
  "В плане есть некорректное упражнение.": "A plan exercise is invalid.",
  "Некорректное подтверждение сервера": "Invalid server acknowledgement",
  "Подтверждение не соответствует исходной записи": "Acknowledgement does not match the original entry",
  "Сначала переведите устройство в офлайн.": "Take this device offline first.",
  "Для восстановления нужен ранее подтверждённый аккаунт.": "Recovery requires a previously verified account.",
  "На устройстве ожидается восстановление истории.": "History recovery pending on this device.",
  "Сначала дождитесь результата удаления": "Wait for deletion to finish",
  "План уже изменился в другой вкладке или на другом устройстве. Открой его заново.": "The plan changed in another tab or on another device. Reopen it.",
  "Подход уже изменился. Открой его заново и проверь данные.": "The set has changed. Reopen it and check the values.",
  "Активная тренировка изменилась в другой вкладке. Ввод сохранён.": "Workout changed in another tab. Your input is saved.",
  "Тренировка больше недоступна. Ввод сохранён.": "Workout is no longer available. Your input is saved.",
  "Номер подхода уже записан в другой вкладке. Обнови экран и повтори сохранение.": "This set number was saved in another tab. Refresh and retry.",
  "Удалено на сервере": "Deleted on server",
  "На сервере есть более свежая версия": "Newer version on server",
  "Старое изменение требует сверки": "Review an earlier change",
  "Запись изменилась на сервере": "Entry changed on server",
  "Эту запись нужно проверить": "Review this entry",
  "Тренировка удалена. Спорный подход можно выгрузить в JSON.": "Workout deleted. Export the conflicting set as JSON.",
  "Связанная прежняя правка": "Related earlier edit",
  "У настройки нет отдельной копии": "No separate copy for this setting",
  "по месяцам": "by month",
  "по неделям": "by week",
  "по дням": "by day",
  "по тренировкам": "by workout",
  "Укажите корректные даты: начало не позже конца, конец не позже сегодня.": "Choose valid dates. Start must be before or on the end date, end no later than today.",
  "Отчёт о тренировках": "Workout report",
  "Доступно обновление": "Update available",
  "Обновление доступно после тренировки": "Update available after your workout",
  "Не удалось проверить совместимость обновления": "Could not check update compatibility",
  "Закрой другие вкладки Gym и повтори после тренировки": "Close other Gym tabs and retry after your workout",
  "Обновление применено. Открыть новую версию": "Updated. Open the new version"
};
export const uiLabel = source => inEnglish() && Object.hasOwn(labels, source) ? labels[source] : source;
export const uiTheme = () => globalThis.document?.documentElement?.dataset?.theme === "titan";
export function chartColor(original) {
  if (!globalThis.document?.documentElement) return original;
  const light = document.documentElement.dataset?.mode === 'light';
  const titan = uiTheme();
  if (!light && !titan) return original;
  const accent = titan ? (light?'#174edc':'#8db6ff') : '#9d4b00';
  const muted = light?'#526078':'#c3cfe0';
  const borders = light?'#d9e0ed':'#314764';
  const background = light?'#ffffff':'#17233b';
  if (/^rgba?[(]255, *181, *71/.test(original)) {
    const rgb = titan ? (light?'23,78,220':'141,182,255') : '157,75,0';
    return original.replace('255, 181, 71',rgb).replace('255,181,71',rgb);
  }
  return ({'#ffb547':accent,'#ffc66d':accent,'#a7a9b0':muted,'#35373c':borders,
    '#25272c':background,'#3b4652':borders,'rgba(43, 52, 62, 0.65)':borders,'#191b20':background,'#8aa7d2':light?'#00756d':'#70d6c3','#fffaf0':light?'#14213b':'#f3f7ff',
    '#f5f5f7':light?'#17233b':'#f5f5f7'})[original] || original;
}
