import { uiText } from "./ui-language.js";
import { deleteOne, getOne, putOne } from "../db.js";
import { ARCHIVE_REASONS, ARCHIVE_SOURCES, validArchiveRows, validArchiveVersion } from "./fitness-archive-contract.js";

export async function loadSupplement(read, expected, checked, lookupVersion, isCurrent) {
  const payload = await read();
  if (!isCurrent()) return null;
  if (!checked(payload)) throw new Error("Invalid supplement");
  if (payload.version === expected) return payload;
  const latest = await lookupVersion?.();
  if (!isCurrent()) return null;
  if (!validArchiveVersion(latest) || latest === expected) throw new Error("Supplement version mismatch");
  const retry = await read();
  if (!isCurrent()) return null;
  if (!checked(retry) || retry.version !== latest) throw new Error("Supplement changed again");
  return retry;
}

export function createFitnessArchive(request, changed, {
  cacheKey = "fitness_archive_offline_v1", readPath = "/api/v2/fitness-archive", validateRows = validArchiveRows, validateExtra = () => true, lookupVersion,
} = {}) {
  const readCache = async () => (await getOne("sync_meta",cacheKey))?.value;
  const checked = value => validArchiveVersion(value?.version) && validateRows(value.rows) && validateExtra(value);
  let snapshot = null;
  let expected;
  let fetching;
  let cacheWork = Promise.resolve();
  const enqueue = (fresh, work) => {
    cacheWork = cacheWork.catch(()=>{}).then(()=>fresh===checkId ? work() : undefined);
    return cacheWork;
  };
  let checkId = 0;
  let availability = "hidden";
  function show(value, state) {
    if (snapshot === value && state===availability) return;
    snapshot = value;
    availability = state;
    changed();
  }
  function lock() {
    ++checkId;
    expected = undefined;
    fetching = null;
    show(null, "hidden");
  }
  function refresh(version) {
    if (version!==undefined && !validArchiveVersion(version)) { lock(); return; }
    if (expected===version && ((snapshot && snapshot.version===version) || fetching || availability==="disabled")) return;
    const fresh = ++checkId;
    expected = version;
    if (!version) show(null,"disabled");
    else if (snapshot?.version!==version) show(null,"loading");
    fetching = (async()=>{
      if (!version) { await enqueue(fresh,()=>deleteOne("sync_meta",cacheKey)); return; }
      const cached = await readCache();
      if (fresh!==checkId) return;
      if (cached?.version===version && checked(cached)) { show(cached,"ready"); return; }
      const payload = await loadSupplement(async()=>{
        const response = await request(readPath,{cache:"no-store"});
        if (!response.ok) throw new Error("Supplement unavailable");
        return response.json();
      }, version, checked, lookupVersion, ()=>fresh===checkId);
      if (!payload) return;
      expected = payload.version;
      await enqueue(fresh,()=>putOne("sync_meta",{key:cacheKey,value:payload}));
      if (fresh===checkId) show(payload,"ready");
    })().catch(()=>{
      if (fresh===checkId && version && !snapshot) show(null,"failed");
    }).finally(()=>{
      if (fresh===checkId) fetching=null;
    });
  }
  return {
    refresh, lock,
    async forget() {
      lock();
      await enqueue(checkId,()=>deleteOne("sync_meta",cacheKey));
    },
    async restoreOffline() {
      const fresh = checkId;
      const saved = await readCache();
      if (fresh===checkId && !navigator.onLine && checked(saved)) show(saved,"ready");
    },
    get rows() {return snapshot?.rows;},
    get payload() {return snapshot;},
    get visible() {return Boolean(snapshot);},
    get availability() {return availability;}
  };
}

const displayDate = day => day.split("-").reverse().join(".");

export function archiveView(archive, filters, escape) {
  const back = uiText("<a class=\"back-link\" href=\"#/history\">← Журнал тренировок</a>", "<a class=\"back-link\" href=\"#/history\">← Workout journal</a>");
  const header = `<header class="screen-header"><h1 class="screen-title">${uiText("Исторические записи", "Historical entries")}</h1></header>`;
  if (!archive.rows) {
    const message = archive.availability==="loading" ? uiText("Загружаем архив…", "Loading historical entries…") :
      uiText("Откройте Gym с подключением к сети, чтобы загрузить доступный вам архив.", "Open Gym online to load historical entries available to you.");
    return `<section class="screen fitness-archive">${back}${header}<p role="status">${message}</p></section>`;
  }
  const rows = archive.rows;
  const counts = {pending:rows.filter(row=>row.status!=="excluded_archive").length};
  counts.excluded=rows.length-counts.pending;
  const years = [...new Set(rows.map(row=>row.day.slice(0,4)))].sort().reverse();
  const filtered = rows.filter(row=>(row.status==="excluded_archive")===(filters.group==="excluded") &&
    (filters.year==="all" || row.day.startsWith(filters.year)) && (!filters.day || row.day===filters.day));
  const cards = filtered.slice(0,filters.limit).map(row=>{
    const fields = [[uiText("Вес в источнике", "Recorded weight"),row.weight],[uiText("Повторы в источнике", "Recorded reps"),row.reps]]
      .filter(([, value])=>value?.trim())
      .map(([name,value])=>`<div><dt>${name}</dt><dd>${escape(value)}</dd></div>`).join("");
    return `<li class="card fitness-archive-entry">
      <p class="small subtle"><time datetime="${row.day}">${displayDate(row.day)}</time> · ${ARCHIVE_SOURCES[row.source].title}</p>
      ${row.status==="excluded_archive" ? "" : `<h2>${escape(row.exercise?.trim() ? row.exercise : uiText("Упражнение без подписи", "Unnamed exercise"))}</h2>`}
      <p class="fitness-archive-reason">${ARCHIVE_REASONS[row.status]}</p>
      ${fields ? `<dl>${fields}</dl>` : ""}
      ${row.note?.trim() ? `<p class="fitness-archive-note"><span class="small subtle">${uiText("Пометка в источнике", "Source note")}</span>${escape(row.note)}</p>` : ""}
    </li>`;
  }).join("");
  const statusButton = (group,label)=>`<button type="button" id="archive-${group}" class="button secondary"
    data-archive-group="${group}" aria-pressed="${filters.group===group}">${label} · ${counts[group]}</button>`;
  return `<section class="screen fitness-archive">${back}${header}
    <p class="small subtle">${uiText("Исходные записи доступны для сверки. Журнал, объём, графики и рекорды их не учитывают.", "Source entries are for reference only. They are excluded from the journal, volume, charts and records.")}</p>
    <div class="card fitness-archive-filters">
      <div class="fitness-archive-switch" aria-label="${uiText("Тип исторических записей", "Historical entry type")}" role="group">
        ${statusButton("pending",uiText("На проверке", "Under review"))}${statusButton("excluded",uiText("Исключения", "Exceptions"))}
      </div>
      <div class="fitness-archive-date-controls">
        <label for="archive-year">${uiText("Год", "Year")}<select class="gym-control" id="archive-year"><option value="all">${uiText("Все годы", "All years")}</option>
          ${years.map(year=>`<option value="${year}" ${filters.year===year?"selected":""}>${year}</option>`).join("")}
        </select></label>
        <label for="archive-day">${uiText("Дата", "Date")}<input class="gym-control" type="date" id="archive-day" value="${escape(filters.day)}"></label>
        ${filters.day ? uiText("<button id=\"archive-clear-date\" type=\"button\" class=\"button ghost\">Сбросить дату</button>", "<button id=\"archive-clear-date\" type=\"button\" class=\"button ghost\">Clear date</button>") : ""}
      </div>
    </div>
    <p class="small subtle" role="status" id="archive-found">${uiText("Записей", "Entries")}: ${filtered.length}</p>
    ${cards ? `<ul class="fitness-archive-list">${cards}</ul>` : uiText("<p>За выбранный период записей нет.</p>", "<p>No records for this period.</p>")}
    ${filtered.length>filters.limit ? uiText("<button class=\"button secondary full\" id=\"archive-more\" type=\"button\">Показать ещё</button>", "<button class=\"button secondary full\" id=\"archive-more\" type=\"button\">Show more</button>") : ""}
  </section>`;
}

export function wireArchiveView(filters, render) {
  function on(selector, event, apply) {
    document.querySelectorAll(selector).forEach(control=>control.addEventListener(event,()=>{
      apply(control);
      render();
    }));
  }
  on("[data-archive-group]","click",button=>Object.assign(filters,{group:button.dataset.archiveGroup,limit:40}));
  on("#archive-year","change",field=>Object.assign(filters,{year:field.value,day:"",limit:40}));
  on("#archive-day","change",field=>Object.assign(filters,{day:field.value,year:field.value ? "all" : filters.year,limit:40}));
  on("#archive-clear-date","click",()=>Object.assign(filters,{day:"",limit:40}));
  on("#archive-more","click",()=>{filters.limit+=40;});
}
