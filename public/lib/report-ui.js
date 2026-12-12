import { displayHistoricalSessionNote } from "./presentation.js";
import { displaySetComment, formatTimeSpent } from "./workout-data.js?v=27";
import { buildReport, catalogReportSnapshot, completedData, workoutsText, setsText, REPORT_PREFIX, REPORT_VERSION, reportCsv, shiftDate, validateRange, weeklyGoal, plural } from './reports.js?v=1';

const esc = value => String(value ?? '').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#039;');
const num = value => new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 1 }).format(value);
const date = value => new Date(`${value}T12:00:00Z`).toLocaleDateString('ru-RU');
const span = range => `${date(range.startDate)} — ${date(range.endDate)}`;
const time = summary => summary.durationWorkouts ? `${summary.estimatedDurationWorkouts ? '≈ ' : ''}${num(summary.durationSeconds / 60)} мин` : 'Нет данных';
let ui = { preset: 'month', range: null, comment: '', activeRoute: null };
let draftReport = null;

export function setReportRange(range) { ui.range = { ...range }; ui.preset = 'custom'; ui.comment = ''; }

export function captureReportDraft() {
  const input = document.querySelector('#report-comment');
  if (input) ui.comment = input.value;
}

export function recordsMarkup(report, limit = 6) {
  const names = new Map(report.exercises.map(e => [e.id, e.name]));
  return `<div class="record-list">${report.records.slice(0,limit).map(r => `<a class="record-item" href="#/session/${esc(r.sessionId)}"><span class="record-gain">+${num(r.weight-r.previousWeight)} кг</span><span><strong>${esc(names.get(r.exerciseId) || r.exerciseId)}</strong><small>${num(r.weight)} кг × ${r.reps} · раньше ${num(r.previousWeight)} кг × ${r.reps}<br>${date(r.date)} · открыть подходы →</small></span></a>`).join('') || '<p class="inline-note">Новых рекордов веса на то же число повторений пока нет. Нужны результаты как минимум двух тренировок.</p>'}</div><p class="inline-note">Фактический эффективный вес в том же упражнении и на том же оборудовании. Расчётный максимум показан отдельно.</p>`;
}

const recordGain = record => record.weight - record.previousWeight;

function setLink(sessionId, setId) {
  const session = `#/session/${encodeURIComponent(sessionId)}`;
  return setId ? `${session}/set/${encodeURIComponent(setId)}` : session;
}

function recordComparisonMarkup(record) {
  const { weight, previousWeight, reps, sessionId, setId, previousSessionId, previousSetId } = record;
  return `<p class="report-record-comparison"><strong>${num(weight)} кг × ${esc(reps)}</strong><span>Раньше ${num(previousWeight)} кг × ${esc(reps)}</span></p>
    <div class="report-record-links">
      <a class="text-link" href="${setLink(sessionId, setId)}">Новый подход ↗</a>
      ${previousSessionId ? `<a class="text-link" href="${setLink(previousSessionId, previousSetId)}">Прежний подход ↗</a>` : ''}
    </div>`;
}

export function groupReportRecords(records) {
  const groups = new Map();
  for (const record of records) {
    // Fresh report records already use the statistics key from personalRecords.
    const key = record.exerciseId;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(record);
  }
  for (const group of groups.values()) group.sort((a, b) => recordGain(b) - recordGain(a));
  return groups;
}

function reportRecordsMarkup(report, groups) {
  const names = new Map(report.exercises.map(exercise => [exercise.id, exercise.name]));
  return `<div class="report-record-groups">${[...groups].map(([exerciseId, [lead, ...others]]) => `
    <article class="report-record-card" data-report-record="${esc(exerciseId)}">
      <header><h4>${esc(names.get(exerciseId) || exerciseId)}</h4><span class="record-gain">+${num(recordGain(lead))} кг</span></header>
      <time datetime="${esc(lead.date)}">${date(lead.date)}</time>
      ${recordComparisonMarkup(lead)}
      ${others.length ? `<details class="report-record-details">
        <summary>Ещё ${others.length} ${plural(others.length, 'сравнение', 'сравнения', 'сравнений')}</summary>
        <ul>${others.map(record => `<li><div class="report-record-subheading">
          <time datetime="${esc(record.date)}">${date(record.date)}</time><span class="record-gain">+${num(recordGain(record))} кг</span>
        </div>${recordComparisonMarkup(record)}</li>`).join('')}</ul>
      </details>` : ''}
    </article>`).join('')}</div>
    <p class="inline-note">Рекорды сравнивают эффективный вес при одинаковом числе повторений на сопоставимом оборудовании.</p>`;
}

export function insightMarkup(report, target = 'report-sessions') {
  return `<ul class="insight-list">${report.insights.map(i => `<li><a href="${i.kind === 'record' ? `#/session/${esc(i.sessionId)}` : i.kind === 'records' ? '#report-records' : i.kind === 'previous' ? '#report-previous' : `#${target}`}" ${i.kind !== 'record' ? 'data-report-anchor' : ''}>${esc(i.text)}<span aria-hidden="true"> ↗</span></a></li>`).join('')}</ul>`;
}

export function reportSparkSvg(report, { distinguishSameDay = false } = {}) {
  if (report.legacyOnly) return "";
  const points = report.sessions.filter(session => !session.legacy);
  if (!points.length) return '';
  const max = Math.max(1,...points.map(s => s.volume));
  const coords = points.map((s,i) => [44 + i / Math.max(1,points.length-1) * 510, 132 - s.volume / max * 100]);
  const first = points[0], last = points.at(-1);
  const sameDay = distinguishSameDay && first.date === last.date;
  const firstTime = first.time?.slice(0, 5), lastTime = last.time?.slice(0, 5);
  const showSeconds = sameDay && firstTime === lastTime;
  const startLabel = sameDay ? first.time?.slice(0, showSeconds ? 8 : 5) : date(first.date);
  const endLabel = sameDay ? last.time?.slice(0, showSeconds ? 8 : 5) : date(last.date);
  const showEndpoints = !sameDay || (startLabel && endLabel && startLabel !== endLabel);
  const labelY = distinguishSameDay ? 155 : 157;
  const labels = showEndpoints ? `<text x="44" y="${labelY}" fill="#71818c" font-size="12">${esc(startLabel)}</text><text x="554" y="${labelY}" text-anchor="end" fill="#71818c" font-size="12">${esc(endLabel)}</text>` : '';
  const dayLabel = sameDay ? `<text x="299" y="${showEndpoints ? 175 : 155}" text-anchor="middle" fill="#71818c" font-size="12">${date(first.date)}</text>` : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 180" width="600" height="180" role="img" aria-label="Объём каждой тренировки в килограммах"><path d="M44 24V132H554" fill="none" stroke="#9aa8b1"/><polyline points="${coords.map(p=>p.join(',')).join(' ')}" fill="none" stroke="#8a4a00" stroke-width="3"/>${coords.map(([x,y], index)=>{
    const point = points[index];
    const circle = `<circle cx="${x}" cy="${y}" r="3" fill="#8a4a00"`;
    return distinguishSameDay ? `${circle}><title>Тренировка ${index + 1} · ${date(point.date)} ${esc(point.time)} · ${num(point.volume)} кг</title></circle>` : `${circle}/>`;
  }).join('')}<text x="40" y="18" fill="#71818c" font-size="12">${num(max)} кг</text>${labels}${dayLabel}</svg>`;
}

function reportVolumeMarkup(report) {
  if (report.legacyOnly) return '<p class="inline-note">Единицы архивных весов не подтверждены.</p>';
  const knownVolumes = report.sessions.filter(session => !session.legacy);
  if (knownVolumes.length === 1) {
    const session = knownVolumes[0];
    return `<a class="report-single-session" href="${setLink(session.id)}">
      <time datetime="${esc(session.date)}">${date(session.date)}</time>
      <strong>${num(session.volume)} кг</strong>
      <span>Открыть тренировку ↗</span>
    </a>`;
  }
  const spark = reportSparkSvg(report, { distinguishSameDay: true });
  if (!spark) return '<p class="inline-note">За выбранный период завершённых тренировок нет.</p>';
  return `<div class="report-spark">${spark}</div><p class="inline-note">Одна точка — одна тренировка. Объём зависит от набора упражнений и сам по себе не означает рост силы.</p>`;
}

function reportVolumeText(report) {
  return report.legacyOnly || (report.historicalCoverage && !report.summary.workouts)
    ? "—" : num(report.summary.volume);
}

function hasActivitySplit(coverage) {
  return Number.isSafeInteger(coverage?.strength) && Number.isSafeInteger(coverage?.cardio);
}

function activityTotals(coverage) {
  return `Всего записей: ${num(coverage.total)} · Силовые подходы: ${num(coverage.strength)} · Кардио: ${num(coverage.cardio)}`;
}

function historicalSummary(coverage) {
  const linkage = `В составе известных тренировок: ${num(coverage.linked)}. `+
    `Без установленной границы тренировки: ${num(coverage.unlinked)} (${num(coverage.daysWithoutSession)} дат). `;
  const known = coverage.knownLoad ? `Подтверждённый исторический объём: ${num(coverage.verifiedVolume)} кг (${num(coverage.knownLoad)} подхода). ` : "";
  if (hasActivitySplit(coverage)) {
    return `Исторических записей: ${num(coverage.entries)}. Силовые подходы: ${num(coverage.entries-coverage.cardio)}. Кардио: ${num(coverage.cardio)}. `+
      `В составе известных тренировок: ${num(coverage.linked)}. `+
      `Без установленной границы тренировки: ${num(coverage.unlinked)}. Затронуто дат: ${num(coverage.daysWithoutSession)}. `+ `Силовые подходы без подтверждённой нагрузки: ${num(coverage.unknownLoad)}. ` + known +
      "График, время и рекорды используют сохранённые метрики тренировок.";
  }
  // Saved version-1 reports from previous releases keep their original interpretation and totals.
  return `Исторических записей: ${num(coverage.entries)}. `+linkage+
    `Без подтверждённой нагрузки: ${num(coverage.unknownLoad)}. `+known+
    "Исторические строки включены в число подходов. Неподтверждённый вес исключён из объёма. По этим строкам не рассчитываются время, рекорды или e1RM.";
}

function reportSetLabel(report) {
  return hasActivitySplit(report.historicalCoverage) ? "Силовые подходы" : "Подходы";
}

function reportSetCount(report) {
  return report.historicalCoverage?.strength ?? report.historicalCoverage?.total ?? report.summary.sets;
}

function reportBody(report, saved) {
  const groups = groupReportRecords(report.records);
  return `<article class="report-document" id="report-document">
    <header class="report-overview">
      <div class="report-heading"><p class="eyebrow">Gins Gym · ${saved ? 'Сохранённый отчёт' : 'Предпросмотр'}</p><h2>${esc(report.title)}</h2><p>${span(report.range)}</p></div>
      <dl class="report-kpis">
        <div><dt>Тренировки</dt><dd>${report.summary.workouts}</dd></div>
        <div><dt>${reportSetLabel(report)}</dt><dd data-report-visible-sets>${reportSetCount(report)}</dd></div>
        <div><dt>Объём, кг</dt><dd data-report-volume>${reportVolumeText(report)}</dd></div>
        <div><dt>Время в зале</dt><dd>${report.summary.durationWorkouts ? `${report.summary.estimatedDurationWorkouts ? '≈ ' : ''}${formatTimeSpent(report.summary.durationSeconds)}` : '—'}</dd></div>
      </dl>
      ${report.summary.durationWorkouts < report.summary.workouts || report.summary.estimatedDurationWorkouts ? `<p class="inline-note">
        ${report.summary.durationWorkouts < report.summary.workouts ? `Время известно для ${report.summary.durationWorkouts} из ${report.summary.workouts} тренировок.` : ''}
        ${report.summary.estimatedDurationWorkouts ? '≈ Обозначает приблизительное время.' : ''}
      </p>` : ''}
      ${hasActivitySplit(report.historicalCoverage) ? `<p class="inline-note" data-report-activity-totals>${esc(activityTotals(report.historicalCoverage))}</p>` : ""}
      ${report.historicalCoverage ? `<p class="inline-note" data-historical-coverage>${esc(historicalSummary(report.historicalCoverage))}${hasActivitySplit(report.historicalCoverage) ? "" : " Объём выше, график и сравнение периодов используют сохранённые метрики тренировок."}</p>` : ""}
    </header>
    <div class="report-columns">
      <div class="report-flow">
        <section class="report-section report-volume"><h3>Объём по тренировкам</h3>${reportVolumeMarkup(report)}</section>
        <section class="report-section report-exercise-summary"><h3>Упражнения</h3><div class="report-table-scroll"><table class="report-table"><thead><tr><th>Упражнение</th><th>Подходы</th><th>Объём, кг</th><th>Лучший вес, кг</th><th>Сохранённый e1RM, кг</th></tr></thead><tbody>${report.exercises.map(e=>`<tr><th scope="row">${esc(e.name)}</th><td>${e.sets}${Number.isInteger(e.workSets) ? `<small class="report-working-cell">${e.workSets} раб.</small>` : ''}</td><td>${e.legacyOnly ? "—" : num(e.volume)}${!e.legacyOnly && Number.isFinite(e.workVolume) ? `<small class="report-working-cell">${num(e.workVolume)} раб.</small>` : ''}</td><td>${e.legacyOnly ? "—" : num(e.bestWeight)}</td><td>${e.e1rm == null ? '—' : num(e.e1rm)}${e.e1rmBasis ? `<small class="small subtle"> ${esc(e.e1rmBasis)}</small>` : ''}</td></tr>`).join('')}</tbody></table></div>${report.workSummary ? '<p class="inline-note">Рабочие подходы и объём — автоматическая оценка по данным на дату тренировки.</p>' : ''}<p class="inline-note">e1RM показывает сохранённую оценку. Веса сравниваются внутри одного упражнения на сопоставимом оборудовании.</p></section>
      </div>
      <div class="report-flow">
        <section class="report-section report-insights"><h3>Что изменилось</h3>${insightMarkup(report)}</section>
        <section class="report-section" id="report-previous">
          <h3>Сравнение периодов</h3>
          ${report.previous ? `<dl class="report-comparison-values">
            <div><dt>${span(report.previousRange)}</dt><dd>${workoutsText(report.previous.workouts)} · ${setsText(report.previous.sets)}</dd></div>
            <div><dt>${span(report.range)}</dt><dd>${workoutsText(report.summary.workouts)} · ${setsText(report.summary.sets)}</dd></div>
          </dl>${report.previousSessions?.length ? `<details class="report-previous-sources"><summary>Тренировки предыдущего периода</summary>${report.previousSessions.map(s=>`<a class="text-link previous-source" href="#/session/${esc(s.id)}">${date(s.date)} · ${esc(s.time?.slice(0,5))} →</a>`).join('')}</details>` : ''}` : `<p class="inline-note">${report.sessionId ? 'Отчёт об одной тренировке. Сравнения с личными рекордами — ниже.' : 'До выбранного периода недостаточно истории для сопоставления равных интервалов.'}</p>`}
        </section>
        <section class="report-section" id="report-records"><h3>Личные рекорды <span class="small subtle">${groups.size}</span></h3>${groups.size ? reportRecordsMarkup(report, groups) : recordsMarkup(report, 0)}</section>
        <section class="report-section" id="report-sessions"><h3>Тренировки и подходы</h3>${report.sessions.map(s=>`<details class="report-session"><summary><span><strong>${date(s.date)}</strong> <small>${esc(s.time)}</small></span><b>${s.legacy ? "—" : `${num(s.volume)} кг`}</b></summary><a class="text-link" href="#/session/${esc(s.id)}">Открыть в дневнике →</a><p>${esc(displayHistoricalSessionNote(s.comment))}</p>${report.exercises.filter(e=>report.rows.some(r=>r[0]===s.id && r[1]===e.id)).map(e=>`<div class="report-exercise"><strong>${esc(e.name)}</strong><ul>${report.rows.filter(r=>r[0]===s.id && r[1]===e.id).map(r=>`<li>№ ${r[8] ?? r[2] ?? "—"}${r[8] != null ? ` <small class="set-source-number">Исходный № ${r[2] ?? "—"}</small>` : ""} · ${s.legacy ? `Повторы: ${r[5]}` : `${num(r[4])} кг × ${r[5]}`}${Number(r[3]) !== Number(r[4]) ? ` (ввод: ${num(r[3])} кг)` : ''}${r[7] ? ` · ${esc(displaySetComment(r[7]))}` : ''}</li>`).join('')}</ul></div>`).join('')}</details>`).join('') || '<p>Тренировок нет.</p>'}</section>
      </div>
    </div>
    ${report.comment ? `<section class="report-section"><h3>Мой комментарий</h3><p class="report-comment-text">${esc(report.comment)}</p></section>` : ''}
    <p class="inline-note report-stamp">Создан ${new Date(report.createdAt).toLocaleString('ru-RU', { timeZone: 'Europe/Moscow' })} МСК · расчёты v${report.version}. ${saved ? 'Цифры зафиксированы на момент сохранения.' : 'После сохранения цифры останутся зафиксированы.'}</p>
  </article>`;
}

export function reportsView(state, today, routeId, header) {
  const routeKey = routeId || 'new';
  if (ui.activeRoute !== routeKey) { ui.activeRoute = routeKey; ui.comment = ''; }
  const saved = routeId?.startsWith(REPORT_PREFIX) ? state.settings[routeId] : null;
  if (routeId?.startsWith(REPORT_PREFIX) && (!saved || saved.version !== REPORT_VERSION)) return `<section class="screen">${header}<h2>Отчёт не найден</h2><a href="#/reports">Все отчёты</a></section>`;
  const session = routeId?.startsWith('ses_') ? state.sessions.find(s=>s.session_id===routeId && s.session_id!==state.currentWorkout?.session_id) : null;
  if (routeId?.startsWith('ses_') && !session) return `<section class="screen">${header}<h2>Завершённая тренировка не найдена</h2><a href="#/reports">Все отчёты</a></section>`;
  const monthRange = { startDate: `${today.slice(0,7)}-01`, endDate: today };
  const range = session ? { startDate: session.local_date, endDate: session.local_date } : ui.range || monthRange;
  const report = saved ? catalogReportSnapshot(saved) : buildReport(state, { range, sessionId: session?.session_id, title: session ? 'Итоги тренировки' : ui.preset === 'week' ? 'Итоги недели' : ui.preset === 'month' ? 'Итоги месяца' : 'Итоги периода', comment: ui.comment });
  draftReport = report;
  const reports = Object.entries(state.settings).filter(([key,value])=>key.startsWith(REPORT_PREFIX) && value?.version===REPORT_VERSION).sort((a,b)=>b[1].createdAt.localeCompare(a[1].createdAt));
  return `<section class="screen reports-screen">${header}
    <div class="reports-layout"><aside class="report-tools" aria-label="Период и экспорт">
      ${!saved && !session ? `<section class="card section report-period"><h2>Период отчёта</h2><div class="segmented-control report-presets" role="group" aria-label="Период отчёта">${[['week','Эта неделя'],['month','Этот месяц'],['previous','Прошлый месяц']].map(([id,label])=>`<button type="button" data-report-preset="${id}" aria-pressed="${ui.preset===id}" class="${ui.preset===id?'active':''}">${label}</button>`).join('')}</div><form id="report-range-form" class="date-range-form"><label>С<span class="date-range-control"><input type="date" name="start" id="report-start" value="${range.startDate}" max="${today}" required></span></label><label>По<span class="date-range-control"><input type="date" name="end" id="report-end" value="${range.endDate}" max="${today}" required></span></label><button class="button secondary" type="submit">Показать</button></form></section>` : ''}
      <section class="card report-export"><h2>Экспорт</h2><div class="report-actions"><button class="button secondary" id="report-csv" type="button">Скачать CSV</button>${saved ? '<a class="button secondary" href="#/reports">Новый отчёт</a>' : ''}</div>
      </section>
    </aside><div class="report-main">
      ${reportBody(report, Boolean(saved))}
      ${!saved ? `<form id="save-report-form" class="card section"><label for="report-comment">Мой комментарий к отчёту</label><textarea id="report-comment" maxlength="2000" rows="3" placeholder="Как прошёл этот период?">${esc(ui.comment)}</textarea><button class="button" type="submit">Сохранить отчёт</button><p class="inline-note">Сохранится на устройстве и синхронизируется с сервером при подключении.</p></form>` : ''}
    </div><aside class="report-library card"><h2>Сохранённые отчёты</h2><p class="inline-note">${reports.length} в архиве</p>${reports.map(([key,r])=>`<a class="report-library-item ${key===routeId?'active':''}" href="#/reports/${esc(key)}"><strong>${esc(r.title)}</strong><span>${span(r.range)}</span><small>${new Date(r.createdAt).toLocaleDateString('ru-RU')} · ${workoutsText(r.summary.workouts)}</small></a>`).join('') || '<p class="inline-note">Сохрани первый отчёт — он появится здесь.</p>'}</aside></div></section>`;
}

export function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a'); a.href=url; a.download=filename; document.body.append(a); a.click(); a.remove();
  setTimeout(()=>URL.revokeObjectURL(url),60000);
}

function arrangeReportTools() {
  const panel=document.querySelector(".report-period");
  if (!panel) return;
  const previous=document.querySelector(".report-more");
  if (matchMedia("(min-width: 1100px)").matches) {
    if (previous) {
      panel.append(previous.querySelector("form"));
      previous.replaceWith(previous.querySelector(".report-export"));
    }
  } else if (!previous) {
    const group=document.createElement("details");
    group.className="quick-tool report-more";
    group.innerHTML="<summary>Свои даты и экспорт</summary>";
    group.open=Boolean(ui.toolsOpen);
    group.append(panel.querySelector("form"),document.querySelector(".report-export"));
    panel.after(group);
    group.addEventListener("toggle",()=>{ if (group.isConnected) ui.toolsOpen=group.open; });
  }
}
if (typeof matchMedia!=="undefined") matchMedia("(min-width: 1100px)").addEventListener("change",arrangeReportTools);

export function wireReports({ state, today, rerender, saveSetting, reload, sync, toast, error }) {
  arrangeReportTools();
  document.querySelectorAll('[data-report-anchor]').forEach(a=>a.addEventListener('click',event=>{event.preventDefault();document.querySelector(a.getAttribute('href'))?.scrollIntoView({behavior:'smooth',block:'start'});}));
  document.querySelectorAll('[data-report-preset]').forEach(button=>button.addEventListener('click',()=>{
    ui.toolsOpen=false;ui.preset=button.dataset.reportPreset;
    if(ui.preset==='week') ui.range={startDate:weeklyGoal([],today,null).startDate,endDate:today};
    else if(ui.preset==='month') ui.range={startDate:`${today.slice(0,7)}-01`,endDate:today};
    else {const end=shiftDate(`${today.slice(0,7)}-01`,-1);ui.range={startDate:`${end.slice(0,7)}-01`,endDate:end};}
    rerender();
  }));
  document.querySelector('#report-range-form')?.addEventListener('submit',event=>{event.preventDefault();try {const form=new FormData(event.currentTarget);ui.range=validateRange({startDate:form.get('start'),endDate:form.get('end')},today);ui.preset='custom';ui.toolsOpen=false;rerender();}catch(e){error(e);}});
  const currentDraft=()=>({...draftReport,comment:document.querySelector('#report-comment')?.value ?? draftReport.comment});
  document.querySelector('#report-csv')?.addEventListener('click',()=>downloadBlob(new Blob([reportCsv(currentDraft())],{type:'text/csv;charset=utf-8'}),`gins-gym-${draftReport.range.startDate}-${draftReport.range.endDate}.csv`));
  document.querySelector('#save-report-form')?.addEventListener('submit',async event=>{
    event.preventDefault();const button=event.currentTarget.querySelector('button');button.disabled=true;
    try {const id=REPORT_PREFIX+crypto.randomUUID();const report={...currentDraft(),id,createdAt:new Date().toISOString()};if(new TextEncoder().encode(JSON.stringify(report)).length>600000)throw new Error('Для сохранения выбери более короткий период. Доступна выгрузка CSV.');await saveSetting(id,report);ui.comment='';await reload();location.hash=`#/reports/${id}`;rerender();toast('Отчёт сохранён');sync().catch(error);}catch(e){button.disabled=false;error(e);}
  });
}

export function hasUnsavedReportComment() {
  captureReportDraft();
  return Boolean(ui.comment?.trim());
}
