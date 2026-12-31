import { uiText, uiFormat, chartColor } from "./ui-language.js";
import { chartInk } from "./chart-dates.js";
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
      <button type="button" class="button secondary" data-expanded-close autofocus>${uiText("Закрыть", "Close")}</button>
    </header>
    <div class="expanded-chart-tools" ${chart ? "" : "hidden"}>
      <div class="expanded-chart-zoom" role="group" aria-label="${uiText("Масштаб по времени", "Time scale")}">
        <button type="button" class="button secondary" data-zoom-out aria-label="${uiText("Уменьшить масштаб", "Zoom out")}">−</button>
        <button type="button" class="button secondary" data-zoom-in aria-label="${uiText("Увеличить масштаб", "Zoom in")}">+</button>
        <button type="button" class="button secondary" data-zoom-reset>${uiText("Сбросить масштаб", "Reset zoom")}</button>
      </div>
      <div class="expanded-chart-periods" role="group" aria-label="${uiText("Быстрый период", "Quick range")}">
        <button type="button" class="button secondary" data-chart-months="1">1 ${uiText("мес.", "mo")}</button>
        <button type="button" class="button secondary" data-chart-months="3">3 ${uiText("мес.", "mo")}</button>
        <button type="button" class="button secondary" data-chart-months="6">6 ${uiText("мес.", "mo")}</button>
        <button type="button" class="button secondary" data-chart-months="0">${uiText("Весь период", "Full period")}</button>
      </div>
      <output data-expanded-range aria-label="${uiText("Видимый период", "Visible range")}"></output>
    </div>
    <div class="expanded-chart-stage">
      ${chart ? '<canvas id="expanded-chart-canvas" tabindex="0" aria-describedby="expanded-chart-instructions"></canvas>' : '<p class="empty-state compact" data-expanded-empty></p>'}
    </div>
    ${chart ? `<section class="expanded-chart-card" aria-labelledby="expanded-point-title">
      <p class="small subtle" id="expanded-chart-instructions">${uiText("Выберите точку. Стрелки на клавиатуре переключают тренировки.", "Select a point. Use the arrow keys to switch workouts.")}</p>
      <div data-chart-selection hidden>
        <div class="expanded-point-summary">
          <div><h3 id="expanded-point-title"></h3><p data-chart-value></p></div>
          <button class="button" type="button" data-chart-open-session>${uiText("Открыть тренировку", "Open workout")}</button>
        </div>
        <label class="expanded-point-choice" hidden>${uiText("Тренировки с этим значением в тот же день", "Workouts with this value on the same day")}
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
  const date = uiFormat(Intl.DateTimeFormat, {
    dateStyle: "medium", timeStyle: "short", timeZone: "UTC",
  });
  const zoomIn = dialog.querySelector("[data-zoom-in]");
  const zoomOut = dialog.querySelector("[data-zoom-out]");
  const reset = dialog.querySelector("[data-zoom-reset]");
  const range = dialog.querySelector("[data-expanded-range]");
  const points = chart.dataset.data.slice();
  const isLine = chart.type === "line";
  const isBar = chart.type === "bar";
  let scale;
  const optionsX={...chart.axisX,...viewport.range};
  const optionsY={...chart.axisY,...(isBar?{}:chart.y)};
  if (isBar) { delete optionsY.max; optionsY.min=0; }
  const alternativesLabel=isBar?uiText("Тренировки за день", "Workouts on this day"):uiText("Тренировки с этим значением в тот же день", "Workouts with this value on the same day");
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
    sets.querySelector("summary").textContent = uiText("Подходы · ", "Sets · ") + point.setLabels.length;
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

  // The selected session sits above neighbouring dots, even for equal timestamps.
  const cursor = {
    id: "sessionCursor",
    afterDatasetsDraw({ctx, scales}) {
      if (!chosen || isBar) return;
      const x = scales.x.getPixelForValue(chosen.x), y = scales.y.getPixelForValue(chosen.y);
      ctx.save();
      ctx.beginPath();
      ctx.arc(x,y,5,0,Math.PI*2);
      ctx.strokeStyle = chartColor("#191b20");
      ctx.lineWidth = 2.5;
      ctx.fillStyle = chartColor("#fffaf0");
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }
  };
  function fitPoints(chart, width) {
    if (isBar || !width) return;
    const {min,max} = viewport.range;
    let visible = 0;
    for (const point of points) if (point.x >= min && point.x <= max) ++visible;
    Object.assign(chart.data.datasets[0], chartInk(visible,width,5));
  }

  try {
    instance = new Chart(canvas, {
      plugins: [cursor],
      type: isLine ? "scatter" : chart.type,
      data: { datasets: [{
        ...chart.dataset, data: points,
        ...(!isBar ? {showLine:false,pointBackgroundColor:chartColor("#ffb547")} : {}),
      }] },
      options: {
        onResize: (chart, size) => fitPoints(chart, size.width),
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
      instructions.textContent=!scale.data.length?uiText("Нет записей в этом интервале.", "No entries in this range."):scale.unit==="session"?
        uiText("Выбери тренировку. Стрелки переключают тренировки.", "Select a workout. Use the arrow keys to switch workouts."):uiText("Выбери столбец, чтобы открыть период. Стрелки переключают тренировки.", "Select a bar to open the period. Use the arrow keys to switch workouts.");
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
    fitPoints(instance,instance.width);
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
  const choose = point => { pick(point); instance.draw(); };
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
