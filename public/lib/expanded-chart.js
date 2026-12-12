import { volumeScale } from "./volume-scale.js";
const HOUR = 60 * 60 * 1000;
const ZOOM = 1.5;
const MOVE_THRESHOLD = 6;
const clamp = (n, min, max) => Math.max(min, Math.min(max, n));

export function createTimeViewport(min, max) {
  const total = max - min;
  const minimum = Math.min(HOUR, total);
  let viewport = { min, max };
  const set = (left, span) => {
    left = clamp(left, min, max - span);
    viewport = { min: left, max: left + span };
    return viewport;
  };
  return {
    get range() { return viewport; },
    get canZoomIn() { return viewport.max - viewport.min > minimum; },
    get canZoomOut() { return viewport.max - viewport.min < total; },
    zoom(factor, anchor = 0.5, destination = anchor) {
      const span = viewport.max - viewport.min;
      const next = clamp(span * factor, minimum, total);
      return set(viewport.min + span * clamp(anchor, 0, 1) - next * clamp(destination, 0, 1), next);
    },
    pan(fraction) {
      const span = viewport.max - viewport.min;
      return set(viewport.min + span * fraction, span);
    },
    select(left, right) { return set(left, clamp(right - left, minimum, total)); },
    reset() { return set(min, total); }
  };
}

function bindPlot(canvas, chart, viewport, paint, onPoint, signal) {
  let pointer;
  let start;
  let last;
  let moved = false;
  let horizontal = false;
  const position = event => {
    const box = canvas.getBoundingClientRect();
    return {
      x: (event.clientX - box.left) * chart.width / box.width,
      y: (event.clientY - box.top) * chart.height / box.height,
    };
  };
  const inside = ({ x, y }) => {
    const { left, right, top, bottom } = chart.chartArea;
    return x >= left && x <= right && y >= top && y <= bottom;
  };
  const width = () => chart.chartArea.right - chart.chartArea.left;
  const anchor = x => (x - chart.chartArea.left) / width();
  const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

  canvas.addEventListener("wheel", event => {
    if (!event.altKey || !event.deltaY || !inside(position(event))) return;
    event.preventDefault();
    viewport.zoom(event.deltaY < 0 ? 1 / ZOOM : ZOOM, anchor(position(event).x));
    paint();
  }, { passive: false, signal });

  canvas.addEventListener("pointerdown", event => {
    if (event.button !== 0 || pointer != null) return;
    const at = position(event);
    if (!inside(at)) return;
    if (event.isTrusted) canvas.setPointerCapture(event.pointerId);
    pointer = event.pointerId;
    start = last = at;
    moved = horizontal = false;
  }, { signal });

  canvas.addEventListener("pointermove", event => {
    if (event.pointerId !== pointer || !width()) return;
    const next = position(event);
    if (!moved) {
      if (distance(start, next) < MOVE_THRESHOLD) return;
      moved = true;
      horizontal = event.pointerType !== "touch" || Math.abs(next.x-start.x) > Math.abs(next.y-start.y);
    }
    if (!horizontal) return;
    viewport.pan((last.x-next.x)/width());
    last = next;
    canvas.classList.add("dragging");
    paint();
  }, { signal });

  const finish = (event, cancelled) => {
    if (event.pointerId !== pointer) return;
    pointer = null;
    canvas.classList.remove("dragging");
    const at = position(event);
    if (!cancelled && !moved && distance(start, at) < MOVE_THRESHOLD && inside(at)) {
      const [element] = chart.getElementsAtEventForMode(event, "nearest", { intersect: true }, false);
      if (element) onPoint(element.index);
    }
  };
  canvas.addEventListener("pointerup", event => finish(event, false), { signal });
  canvas.addEventListener("pointercancel", event => finish(event, true), { signal });
  canvas.addEventListener("lostpointercapture", event => finish(event, true), { signal });
}

export function openExpandedChart({ exercise, metric, emptyMessage, chart, resume, onOpen, onClose }) {
  if (document.querySelector("#expanded-progress-chart")) return;
  const dialog = document.createElement("dialog");
  dialog.id = "expanded-progress-chart";
  dialog.className = "expanded-chart";
  dialog.setAttribute("aria-labelledby", "expanded-chart-title");
  dialog.innerHTML = `
    <header class="expanded-chart-header">
      <div><h2 id="expanded-chart-title"></h2><p data-expanded-metric></p></div>
      <button type="button" class="button secondary" data-expanded-close autofocus>Закрыть</button>
    </header>
    <div class="expanded-chart-tools" ${chart ? "" : "hidden"}>
      <div class="expanded-chart-zoom" role="group" aria-label="Масштаб по времени">
        <button type="button" class="button secondary" data-zoom-out aria-label="Уменьшить масштаб">−</button>
        <button type="button" class="button secondary" data-zoom-in aria-label="Увеличить масштаб">+</button>
        <button type="button" class="button secondary" data-zoom-reset>Сбросить масштаб</button>
      </div>
      <div class="expanded-chart-periods" role="group" aria-label="Быстрый период">
        <button type="button" class="button secondary" data-chart-months="1">1 мес.</button>
        <button type="button" class="button secondary" data-chart-months="3">3 мес.</button>
        <button type="button" class="button secondary" data-chart-months="6">6 мес.</button>
        <button type="button" class="button secondary" data-chart-months="0">Весь период</button>
      </div>
      <output data-expanded-range aria-label="Видимый период"></output>
    </div>
    <div class="expanded-chart-stage">
      ${chart ? '<canvas id="expanded-chart-canvas" tabindex="0" aria-describedby="expanded-chart-instructions"></canvas>' : '<p class="empty-state compact" data-expanded-empty></p>'}
    </div>
    ${chart ? `<section class="expanded-chart-card" aria-labelledby="expanded-point-title">
      <p class="small subtle" id="expanded-chart-instructions">Выберите точку. Стрелки на клавиатуре переключают тренировки.</p>
      <div data-chart-selection hidden>
        <div class="expanded-point-summary">
          <div><h3 id="expanded-point-title"></h3><p data-chart-value></p></div>
          <button class="button" type="button" data-chart-open-session>Открыть тренировку</button>
        </div>
        <label class="expanded-point-choice" hidden>Тренировки с этим значением в тот же день
          <select class="gym-control" data-chart-alternatives></select>
        </label>
        <details data-chart-sets><summary></summary><ul></ul></details>
      </div>
    </section>` : ""}
  `;
  dialog.querySelector("h2").textContent = exercise;
  dialog.querySelector("[data-expanded-metric]").textContent = metric;
  const canvas = dialog.querySelector("canvas");
  if (canvas) canvas.setAttribute("aria-label", exercise + " · " + metric);
  else dialog.querySelector("[data-expanded-empty]").textContent = emptyMessage;

  const listeners = new AbortController();
  const { signal } = listeners;
  let instance;
  let navigating = false;
  dialog.querySelector("[data-expanded-close]").addEventListener("click", () => dialog.close(), { signal });
  window.addEventListener("hashchange", () => {
    navigating = true;
    if (dialog.open) dialog.close();
  }, { signal });
  dialog.addEventListener("close", () => {
    listeners.abort();
    instance?.destroy();
    dialog.remove();
    if (!navigating) onClose();
  }, { once: true });
  document.body.append(dialog);
  dialog.showModal();
  if (!chart) return;

  const viewport = createTimeViewport(chart.x.min, chart.x.max);
  if (resume?.range) viewport.select(resume.range.min, resume.range.max);
  const date = new Intl.DateTimeFormat("ru-RU", {
    dateStyle: "medium", timeStyle: "short", timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
  });
  const zoomIn = dialog.querySelector("[data-zoom-in]");
  const zoomOut = dialog.querySelector("[data-zoom-out]");
  const reset = dialog.querySelector("[data-zoom-reset]");
  const range = dialog.querySelector("[data-expanded-range]");
  const points = chart.dataset.data.map(point => ({ ...point }));
  const isLine = chart.type === "line";
  const isBar = chart.type === "bar";
  let scale;
  const optionsX={...chart.axisX,...viewport.range};
  const optionsY={...chart.axisY,...(isBar?{}:chart.y)};
  if (isBar) { delete optionsY.max; optionsY.min=0; }
  const alternativesLabel=isBar?"Тренировки за день":"Тренировки с этим значением в тот же день";
  const periodControls = [...dialog.querySelectorAll("[data-chart-months]")];
  let period = resume ? resume.period : "0";
  let chosen;
  const selection = dialog.querySelector("[data-chart-selection]");
  const instructions = dialog.querySelector("#expanded-chart-instructions");
  const alternatives = dialog.querySelector("[data-chart-alternatives]");
  alternatives.parentElement.firstChild.textContent=alternativesLabel;
  const sets = dialog.querySelector("[data-chart-sets]");
  const pick = point => {
    chosen = point;
    selection.hidden = !point;
    instructions.hidden = !!point;
    if (!point) return;
    dialog.querySelector("#expanded-point-title").textContent = point.title;
    dialog.querySelector("[data-chart-value]").textContent = metric + " · " + point.valueLabel;
    const {min,max} = viewport.range;
    const matching = points.filter(item => item.date === point.date && (isBar || item.y === point.y) && item.x >= min && item.x <= max);
    alternatives.replaceChildren(...matching.map(item => new Option(item.title, item.sessionId)));
    alternatives.value = point.sessionId;
    alternatives.parentElement.hidden = matching.length < 2;
    sets.querySelector("summary").textContent = "Подходы · " + point.setLabels.length;
    sets.querySelector("ul").replaceChildren(...point.setLabels.map(text => {
      const li = document.createElement("li");
      li.textContent = text;
      return li;
    }));
  };
  dialog.querySelector("[data-chart-open-session]").addEventListener("click", () => {
    if (!chosen?.sessionId) return;
    navigating = true;
    dialog.close();
    onOpen(chosen.sessionId, { range: viewport.range, period, sessionId: chosen.sessionId, setsOpen: sets.open });
  }, { signal });
  pick(points.find(point => point.sessionId && point.sessionId === resume?.sessionId));
  if (chosen) {
    sets.open = !!resume.setsOpen;
    dialog.querySelector("[data-chart-open-session]").focus({ preventScroll: true });
  }

  try {
    instance = new Chart(canvas, {
      type: isLine ? "scatter" : chart.type,
      data: { datasets: [{
        ...chart.dataset, data: points,
        ...(isLine ? {
          showLine: false, pointRadius: 5, pointHitRadius: 10,
          pointBackgroundColor: ctx => ctx.raw?.sessionId === chosen?.sessionId ? "#fffaf0" : "#ffb547",
        } : {}),
      }] },
      options: {
        responsive: true, maintainAspectRatio: false, animation: false,
        events: ["mousemove", "mouseout"],
        interaction: { mode: "nearest", intersect: true },
        scales: { x: optionsX, y: optionsY },
        plugins: { legend: { display: false }, tooltip: isBar?{...chart.tooltip,callbacks:{
          title:items=>items[0]?.raw?.title??"",label:item=>metric+" · "+item.raw.valueLabel
        }}:chart.tooltip },
      },
    });
  } catch (error) {
    dialog.close();
    throw error;
  }

  const paint = () => {
    Object.assign(instance.options.scales.x, viewport.range);
    const { min, max } = viewport.range;
    if (isBar) {
      scale=volumeScale(points,viewport.range,chart.metricKey,instance.chartArea.right-instance.chartArea.left);
      Object.assign(instance.data.datasets[0],{data:scale.data,barThickness:scale.thickness});
      dialog.querySelector("[data-expanded-metric]").textContent=metric+" "+scale.label;
      instructions.textContent=!scale.data.length?"Нет записей в этом интервале.":scale.unit==="session"?
        "Выбери тренировку. Стрелки переключают тренировки.":"Выбери столбец, чтобы открыть период. Стрелки переключают тренировки.";
    }
    const stamp = time => max-min>86400000
      ? new Date(time+10800000).toISOString().slice(0,10).split("-").reverse().join(".")
      : date.format(time);
    range.textContent = stamp(min) + " — " + stamp(max);
    zoomIn.disabled = !viewport.canZoomIn;
    zoomOut.disabled = reset.disabled = !viewport.canZoomOut;
    periodControls.forEach(button => button.setAttribute("aria-pressed", String(button.dataset.chartMonths === period)));
    if (chosen && (chosen.x < min || chosen.x > max)) {
      if (selection.contains(document.activeElement)) canvas.focus({ preventScroll: true });
      pick(undefined);
    } else if (chosen) pick(chosen);
    instance.update("none");
  };
  const buttonAnchor = () => points.length === 1
    ? (points[0].x - viewport.range.min) / (viewport.range.max - viewport.range.min) : 0.5;
  zoomIn.addEventListener("click", () => { period = null; viewport.zoom(1 / ZOOM, buttonAnchor()); paint(); }, { signal });
  zoomOut.addEventListener("click", () => { period = null; viewport.zoom(ZOOM, buttonAnchor()); paint(); }, { signal });
  const selectPeriod = months => {
    period = months;
    if (months === "0") viewport.reset();
    else {
      const end = new Date(Math.min(chart.x.max, points.at(-1).x + 12*HOUR));
      const start = new Date(end);
      const day = start.getUTCDate();
      start.setUTCDate(1);
      start.setUTCMonth(start.getUTCMonth() - Number(months));
      const endOfMonth = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth()+1, 0)).getUTCDate();
      start.setUTCDate(Math.min(day, endOfMonth));
      viewport.select(Math.max(chart.x.min, +start), +end);
    }
    paint();
  };
  reset.addEventListener("click", () => selectPeriod("0"), { signal });
  periodControls.forEach(button => button.addEventListener("click", () => selectPeriod(button.dataset.chartMonths), { signal }));
  let pending = 0;
  const schedulePaint = () => {
    period = null;
    if (!pending) pending = requestAnimationFrame(() => { pending = 0; paint(); });
  };
  signal.addEventListener("abort", () => cancelAnimationFrame(pending), { once: true });
  const choose = point => { pick(point); instance.update("none"); };
  alternatives.addEventListener("change", () => choose(points.find(point => point.sessionId === alternatives.value)), { signal });
  bindPlot(canvas, instance, viewport, schedulePaint, index => {
    const point=instance.data.datasets[0].data[index];
    if (!point) return;
    if (point.interval) {
      period=null;
      pick(undefined);
      viewport.select(...point.interval);
      paint();
    } else choose(point);
  }, signal);
  canvas.addEventListener("keydown", event => {
    const direction = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
    if (!direction) return;
    event.preventDefault();
    const { min, max } = viewport.range;
    const visible = points.filter(point => point.x >= min && point.x <= max);
    if (!visible.length) return;
    const selected = visible.indexOf(chosen);
    const index = selected < 0 ? (direction > 0 ? 0 : visible.length - 1) : clamp(selected + direction, 0, visible.length - 1);
    choose(visible[index]);
  }, { signal });
  paint();
}
