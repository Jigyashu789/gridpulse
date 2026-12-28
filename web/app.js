/* GridPulse static dashboard: reads data/site.json published by the daily pipeline. */
"use strict";

const C = { amber: "#f5b700", amberSoft: "rgba(245,183,0,.18)", teal: "#3ccfb4", blue: "#6aa8ff",
  muted: "#8b98a8", line: "#263040", text: "#e6edf3", green: "#4cd27a" };
let TZ = "Europe/Berlin";
const charts = {};

const fmtHour = (iso) => new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit",
  timeZone: TZ }).format(new Date(iso));
const fmtDayHour = (iso) => new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "2-digit",
  hour: "2-digit", timeZone: TZ }).format(new Date(iso));
const localHour = (iso) => Number(new Intl.DateTimeFormat("en-GB", { hour: "2-digit",
  hourCycle: "h23", timeZone: TZ }).format(new Date(iso)));
const eur = (v, d = 2) => "€" + Number(v).toLocaleString("en-US", { minimumFractionDigits: d,
  maximumFractionDigits: d });
const $ = (id) => document.getElementById(id);

function baseOptions(yTitle, extra = {}) {
  return {
    responsive: true, maintainAspectRatio: false, animation: false,
    interaction: { mode: "index", intersect: false },
    plugins: { legend: { labels: { color: C.muted, boxWidth: 12 } },
      tooltip: { backgroundColor: "#0b0f14", borderColor: C.line, borderWidth: 1 } },
    scales: {
      x: { ticks: { color: C.muted, maxRotation: 0, autoSkip: true, maxTicksLimit: 12 },
        grid: { color: "rgba(38,48,64,.5)" } },
      y: { title: { display: !!yTitle, text: yTitle, color: C.muted },
        ticks: { color: C.muted }, grid: { color: "rgba(38,48,64,.5)" } },
    },
    ...extra,
  };
}

function draw(id, config) {
  if (charts[id]) charts[id].destroy();
  charts[id] = new Chart($(id), config);
}

/* ---------------------------------------------------------------- scheduler (mirrors optimize.py) */
function block(n, start, energy, power) {
  const alloc = new Array(n).fill(0);
  let rem = energy, i = start;
  while (rem > 1e-9 && i < n) { const mw = Math.min(power, rem); alloc[i] = mw; rem -= mw; i++; }
  return alloc;
}
function optimal(prices, energy, power, contiguous) {
  const n = prices.length;
  if (contiguous) {
    const len = Math.ceil(energy / power - 1e-9);
    let best = 0, bestCost = Infinity;
    for (let s = 0; s + len <= n; s++) {
      const a = block(n, s, energy, power);
      const c = a.reduce((t, mw, i) => t + mw * prices[i], 0);
      if (c < bestCost) { bestCost = c; best = s; }
    }
    return block(n, best, energy, power);
  }
  const order = prices.map((p, i) => [p, i]).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const alloc = new Array(n).fill(0);
  let rem = energy;
  for (const [, i] of order) { if (rem <= 1e-9) break; const mw = Math.min(power, rem); alloc[i] = mw; rem -= mw; }
  return alloc;
}
const dot = (a, b) => a.reduce((t, v, i) => t + v * (b[i] ?? 0), 0);

function runScheduler(d) {
  const hours = d.forecast.hours;
  const energy = +$("energy").value, power = +$("power").value;
  const from = +$("from").value, to = +$("to").value;
  const contig = $("contig").checked, risk = $("risk").checked;
  const inWin = hours.map((h) => { const lh = localHour(h.time); return lh >= from && lh < to; });
  const idx = hours.map((_, i) => i).filter((i) => inWin[i]);
  const out = $("schedResult");
  if (!(energy > 0 && power > 0) || to <= from) { out.innerHTML = `<p class="err">Check the inputs.</p>`; return; }
  if (energy / power > idx.length + 1e-9) {
    out.innerHTML = `<p class="err">${energy} MWh does not fit in ${idx.length} h at ${power} MW.</p>`; return;
  }
  const basis = idx.map((i) => (risk ? hours[i].p90 : hours[i].p50));
  const p50 = idx.map((i) => hours[i].p50);
  const opt = optimal(basis, energy, power, contig);
  let bStart = idx.findIndex((i) => localHour(hours[i].time) >= Math.max(from, 8));
  if (bStart < 0 || idx.length - bStart < Math.ceil(energy / power - 1e-9)) bStart = 0;
  const base = block(idx.length, bStart, energy, power);
  const cOpt = dot(opt, p50), cBase = dot(base, p50);
  const saving = cBase - cOpt, pct = cBase > 0 ? (100 * saving) / cBase : 0;
  const ci = d.carbon_proxy && d.carbon_proxy.length ? idx.map((i) => d.carbon_proxy[i]) : null;
  const co2 = ci && ci.every((v) => v != null)
    ? `<div><small>CO₂ (proxy)</small><b>${(dot(opt, ci) / 1000).toFixed(2)} t</b><small>vs ${(dot(base, ci) / 1000).toFixed(2)} t routine</small></div>`
    : `<div><small>Hours used</small><b>${opt.filter((v) => v > 0).length}</b><small>of ${idx.length} in window</small></div>`;
  out.innerHTML = `
    <div><small>Optimised cost</small><b>${eur(cOpt)}</b><small>${(cOpt / energy).toFixed(1)} €/MWh avg</small></div>
    <div><small>08:00 routine</small><b>${eur(cBase)}</b><small>${(cBase / energy).toFixed(1)} €/MWh avg</small></div>
    <div class="save"><small>Saving</small><b>${eur(saving)}</b><small>${pct.toFixed(1)}% cheaper</small></div>${co2}`;

  const full = (arr) => { const a = new Array(hours.length).fill(0); idx.forEach((i, k) => (a[i] = arr[k])); return a; };
  draw("schedChart", {
    data: {
      labels: hours.map((h) => fmtHour(h.time)),
      datasets: [
        { type: "bar", label: "Optimised (MW)", data: full(opt), backgroundColor: C.teal, yAxisID: "y" },
        { type: "bar", label: "08:00 routine (MW)", data: full(base), backgroundColor: "rgba(139,152,168,.45)", yAxisID: "y" },
        { type: "line", label: "P50 price (€/MWh)", data: hours.map((h) => h.p50), borderColor: C.amber,
          pointRadius: 0, borderWidth: 2, yAxisID: "y2" },
      ],
    },
    options: baseOptions("MW", { scales: { ...baseOptions("MW").scales,
      y2: { position: "right", title: { display: true, text: "€/MWh", color: C.muted },
        ticks: { color: C.muted }, grid: { display: false } } } }),
  });
}

/* ---------------------------------------------------------------- sections */
function renderHeader(d) {
  TZ = d.timezone || TZ;
  $("zone").textContent = d.bidding_zone;
  const f = d.forecast;
  const when = window.GPMarkets.dayLabel(f.market_day, TZ);
  $("fcTitle").textContent = when.diff === 1 ? "Tomorrow's price forecast" : when.diff === 0 ? "Today's price forecast"
    : `Price forecast for ${f.market_day}${when.stale ? " (latest available)" : ""}`;
  const est = window.GPMarkets.estimateNote(f);
  $("meta").textContent = `Forecast for market day ${f.market_day} · published ${new Date(f.issued_at).toUTCString().slice(5, 22)} UTC · times in ${TZ}` + (est ? ` · ⚠ ${est}` : "");
  const p = f.hours.map((h) => h.p50);
  const mean = p.reduce((a, b) => a + b, 0) / p.length;
  const iMin = p.indexOf(Math.min(...p)), iMax = p.indexOf(Math.max(...p));
  const ex = f.example_schedule;
  $("kpis").innerHTML = [
    ["Avg forecast price", `${mean.toFixed(1)}`, "€/MWh, P50"],
    ["Cheapest hour", fmtHour(f.hours[iMin].time), `${p[iMin].toFixed(1)} €/MWh`],
    ["Peak hour", fmtHour(f.hours[iMax].time), `${p[iMax].toFixed(1)} €/MWh`],
    ["Shift 4 MWh, save", eur(ex.saving_eur, 0), `${ex.saving_pct}% vs 08:00 start`],
  ].map(([l, v, s]) => `<div class="kpi"><div class="l">${l}</div><div class="v">${v}</div><div class="s">${s}</div></div>`).join("");
}

function renderForecast(d) {
  const h = d.forecast.hours, labels = h.map((x) => fmtHour(x.time));
  draw("fcChart", {
    type: "line",
    data: { labels, datasets: [
      { label: "P90", data: h.map((x) => x.p90), borderColor: "transparent", pointRadius: 0, fill: "+1", backgroundColor: C.amberSoft },
      { label: "P10", data: h.map((x) => x.p10), borderColor: "transparent", pointRadius: 0, fill: false },
      { label: "P50 forecast", data: h.map((x) => x.p50), borderColor: C.amber, borderWidth: 2.5, pointRadius: 0, tension: .25 },
      { label: "Same hour yesterday", data: h.map((x) => x.naive), borderColor: C.muted, borderDash: [5, 5], pointRadius: 0, borderWidth: 1.5 },
    ] },
    options: baseOptions("€/MWh", { plugins: { legend: { display: false } } }),
  });
  const b = d.forecast.briefing;
  $("briefing").textContent = b && b.text ? b.text : "";
  $("briefing").style.display = b && b.text ? "" : "none";
}

function renderBacktest(d) {
  const bt = d.backtest;
  if (!bt || !bt.summary || !bt.summary.days) {
    $("btKpis").innerHTML = `<p class="hint">Backtest report not generated yet.</p>`; return;
  }
  const s = bt.summary;
  $("btMeta").textContent = `${s.days} market days, rolling origin · ${bt.generated_at.slice(0, 10)}`;
  $("btKpis").innerHTML = [
    ["MAE", `${s.mae_model.toFixed(1)} €/MWh`],
    ["Best naive MAE", `${Math.min(s.mae_naive24, s.mae_snaive).toFixed(1)}`],
    ["Error reduction", `${(100 * s.skill_vs_best_naive).toFixed(0)}%`],
    ["P10–P90 coverage", `${(100 * s.coverage_p10_p90).toFixed(0)}% <small>(target 80)</small>`],
  ].map(([l, v]) => `<div>${l}<b>${v}</b></div>`).join("");
  const ser = bt.series;
  if (ser && ser.time && ser.time.length) {
    draw("btChart", {
      type: "line",
      data: { labels: ser.time.map(fmtDayHour), datasets: [
        { label: "Actual", data: ser.y, borderColor: C.text, borderWidth: 1.5, pointRadius: 0 },
        { label: "Forecast P50", data: ser.p50, borderColor: C.amber, borderWidth: 1.5, pointRadius: 0 },
        { label: "Naive", data: ser.naive24, borderColor: C.muted, borderDash: [4, 4], borderWidth: 1, pointRadius: 0 },
      ] },
      options: baseOptions("€/MWh"),
    });
  }
  const dec = s.decision;
  if (dec) {
    $("btDecision").innerHTML = `Paid at actual prices over ${dec.days} days, scheduling a ${dec.job} on the forecast saved
      <b>${eur(dec.saving_vs_routine_eur, 0)}</b> (${dec.saving_vs_routine_pct.toFixed(1)}%) vs an 08:00 routine —
      <b>${(100 * dec.savings_capture).toFixed(0)}%</b> of what perfect foresight would have saved${
      dec.savings_capture_naive != null ? ` (naive forecast: ${(100 * dec.savings_capture_naive).toFixed(0)}%)` : ""}.`;
  }
}

function renderMonitoring(d) {
  const m = d.monitoring, el = $("monitor");
  if (!m || !m.live || m.live.status !== "ok") {
    el.innerHTML = `<p class="hint">Every published forecast is logged and scored once the actual prices are known. Scores appear after the first forecast day has passed.</p>`;
  } else {
    const lv = m.live, dr = m.drift || {};
    el.innerHTML = `<div class="mini-kpis">
      <div>Live MAE (${lv.window_days} d)<b>${lv.mae.toFixed(1)}</b></div>
      <div>Naive MAE<b>${lv.mae_naive != null ? lv.mae_naive.toFixed(1) : "–"}</b></div>
      <div>Coverage<b>${(100 * lv.coverage_p10_p90).toFixed(0)}%</b></div>
      <div>Drift<b class="${dr.alert ? "alert" : "ok"}">${dr.alert ? "ALERT" : "OK"}</b></div></div>
      ${dr.alert ? `<p class="alert">${dr.reason}</p>` : ""}`;
  }
  const la = d.live_accuracy;
  if (la && la.day && la.day.length) {
    $("liveChart").parentElement.style.display = "";
    draw("liveChart", { type: "line", data: { labels: la.day, datasets: [
      { label: "Model MAE", data: la.mae, borderColor: C.amber, pointRadius: 3 },
      { label: "Naive MAE", data: la.mae_naive, borderColor: C.muted, borderDash: [4, 4], pointRadius: 2 },
    ] }, options: baseOptions("€/MWh") });
  } else {
    $("liveChart").parentElement.style.display = "none";
  }
}

function renderMarket(d) {
  const m = d.market;
  if (!m || !m.time || !m.time.length) return;
  const ren = m.time.map((_, i) => (m.wind_onshore?.[i] ?? 0) + (m.wind_offshore?.[i] ?? 0) + (m.solar?.[i] ?? 0));
  const ds = [
    { type: "line", label: "Price (€/MWh)", data: m.price, borderColor: C.amber, borderWidth: 1.8, pointRadius: 0, yAxisID: "y" },
  ];
  if (m.wind_onshore || m.solar) {
    ds.push({ type: "line", label: "Wind + solar (MW)", data: ren, borderColor: C.teal, backgroundColor: "rgba(60,207,180,.12)",
      fill: true, borderWidth: 1, pointRadius: 0, yAxisID: "y2" });
  }
  const opts = baseOptions("€/MWh");
  opts.scales.y2 = { position: "right", title: { display: true, text: "MW", color: C.muted }, ticks: { color: C.muted }, grid: { display: false } };
  draw("mktChart", { data: { labels: m.time.map(fmtDayHour), datasets: ds }, options: opts });
}

async function main() {
  let current = null;
  ["energy", "power", "from", "to", "contig", "risk"].forEach((id) =>
    $(id).addEventListener("input", () => current && runScheduler(current)));
  await window.GPMarkets.bind($("market"), async (zone) => {
    try {
      const d = await window.GPMarkets.site(zone);
      if (!d.forecast) throw new Error("no forecast yet");
      current = d;
      Chart.defaults.font.family = getComputedStyle(document.body).fontFamily;
      renderHeader(d); renderForecast(d); renderBacktest(d); renderMonitoring(d); renderMarket(d);
      runScheduler(d);
    } catch (e) {
      $("meta").innerHTML = `<span class="err">Could not load the latest forecast (${e.message}).</span>`;
    }
  });
}
document.addEventListener("DOMContentLoaded", main);
