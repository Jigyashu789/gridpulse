/* GridPulse landing page: live hero card, backtest proof points, ROI replay on real prices, pilot form. */
"use strict";

const $ = (id) => document.getElementById(id);
let TZ = "Europe/Berlin";
const eur = (v, d = 0) => "€" + Number(v).toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d });
const parts = (iso) => {
  const f = new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23" });
  const o = Object.fromEntries(f.formatToParts(new Date(iso)).map((p) => [p.type, p.value]));
  return { day: `${o.year}-${o.month}-${o.day}`, hour: Number(o.hour) };
};
const hhmm = (iso) => String(parts(iso).hour).padStart(2, "0") + ":00";
const charts = {};
function draw(id, cfg) { if (charts[id]) charts[id].destroy(); charts[id] = new Chart($(id), cfg); }
const axis = { ticks: { color: "#8b98a8", maxRotation: 0, autoSkip: true, maxTicksLimit: 8 }, grid: { color: "rgba(38,48,64,.5)" } };

function hero(d) {
  const f = d.forecast; if (!f) return;
  const h = f.hours, p = h.map((x) => x.p50);
  const iMin = p.indexOf(Math.min(...p)), iMax = p.indexOf(Math.max(...p));
  const when = window.GPMarkets.dayLabel(f.market_day, TZ);
  $("hWhen").textContent = when.text;
  $("hDay").textContent = "· " + f.market_day + (when.stale ? " · today's update is delayed" : "");
  $("hCheap").textContent = `${hhmm(h[iMin].time)} · ${p[iMin].toFixed(0)} €/MWh`;
  $("hDear").textContent = `${hhmm(h[iMax].time)} · ${p[iMax].toFixed(0)} €/MWh`;
  $("hSpread").textContent = `${(p[iMax] - p[iMin]).toFixed(0)} €/MWh`;
  draw("heroChart", { type: "line", data: { labels: h.map((x) => hhmm(x.time)), datasets: [
    { data: h.map((x) => x.p90), borderColor: "transparent", pointRadius: 0, fill: "+1", backgroundColor: "rgba(245,183,0,.18)" },
    { data: h.map((x) => x.p10), borderColor: "transparent", pointRadius: 0 },
    { data: p, borderColor: "#f5b700", borderWidth: 2, pointRadius: 0, tension: .3 },
  ] }, options: { responsive: true, maintainAspectRatio: false, animation: false, plugins: { legend: { display: false }, tooltip: { enabled: false } },
    scales: { x: axis, y: { ...axis, ticks: { ...axis.ticks, maxTicksLimit: 4 } } } } });
}

function proof(d) {
  const s = d.backtest && d.backtest.summary; if (!s || !s.days) return;
  if (s.decision) $("pCapture").textContent = Math.round(100 * s.decision.savings_capture) + "%";
  $("pSkill").textContent = Math.round(100 * s.skill_vs_best_naive) + "%";
  $("pCoverage").textContent = Math.round(100 * s.coverage_p10_p90) + "%";
}

/* Replay a full year of nights at actual prices: charge-on-plug-in vs cheapest hours before departure. */
let points = [];
function localPoints(h) {
  const t0 = new Date(h.start).getTime(), step = (h.step_minutes || 60) * 60e3;
  const f = new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23" });
  return h.price.map((price, i) => {
    const o = Object.fromEntries(f.formatToParts(new Date(t0 + i * step)).map((p) => [p.type, p.value]));
    return { day: `${o.year}-${o.month}-${o.day}`, hour: Number(o.hour), price };
  });
}

function clearRoi(note) {
  ["rYear", "rDumb", "rSmart"].forEach((id) => { $(id).textContent = "–"; });
  $("rPct").textContent = note; $("roiBasis").textContent = "";
  if (charts.roiChart) { charts.roiChart.destroy(); delete charts.roiChart; }
}

function roi() {
  if (!points.length) return clearRoi("Price history is unavailable right now.");
  const fleet = { vans: +$("rVans").value, kwh: +$("rKwh").value, kw: +$("rKw").value, hin: +$("rIn").value, hout: +$("rOut").value };
  const { vans, kwh, kw, hin, hout } = fleet, windowLen = 24 - hin + hout, need = kwh / kw;
  if (!(vans > 0 && kwh > 0 && kw > 0)) return clearRoi("Enter your fleet to see the saving.");
  if (need > windowLen + 1e-9) return clearRoi(`${kwh} kWh at ${kw} kW needs ${need.toFixed(1)} h but the vans are parked ${windowLen} h.`);
  const nights = window.RoiCore.replay(points, fleet);
  if (!nights.length) return clearRoi("Not enough price history.");
  const s = window.RoiCore.summary(nights);
  $("rYear").textContent = eur(s.yearly);
  $("rPct").textContent = `${s.pct.toFixed(0)}% lower energy cost · ${(vans * kwh / 1000 * 365).toFixed(0)} MWh/year`;
  $("rDumb").textContent = eur(s.dumb); $("rSmart").textContent = eur(s.smart);
  $("roiBasis").textContent = `Replayed on ${s.nights} real nights, ${nights[0].day} – ${nights[nights.length - 1].day}`;
  draw("roiChart", { type: "bar", data: { labels: s.months.map((m) => m.month), datasets: [
    { label: "Charging on plug-in", data: s.months.map((m) => m.dumb), backgroundColor: "rgba(139,152,168,.5)" },
    { label: "Cheapest hours", data: s.months.map((m) => m.smart), backgroundColor: "#3ccfb4" },
  ] }, options: { responsive: true, maintainAspectRatio: false, animation: false,
    plugins: { legend: { labels: { color: "#8b98a8", boxWidth: 12 } } },
    scales: { x: axis, y: { ...axis, title: { display: true, text: "€ per night", color: "#8b98a8" } } } } });
}

function leadForm() {
  const form = $("leadForm"), msg = $("leadMsg");
  document.querySelectorAll("[data-plan]").forEach((a) => a.addEventListener("click", () => { form.plan.value = a.dataset.plan; }));
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const btn = form.querySelector("button"); btn.disabled = true; msg.className = "fine"; msg.textContent = "Sending…";
    const body = Object.fromEntries(new FormData(form).entries());
    try {
      const r = await fetch("/api/lead", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || r.status);
      form.reset(); msg.className = "fine ok"; msg.textContent = "Thanks — we'll get back to you within two working days.";
    } catch (err) {
      msg.className = "fine err"; msg.textContent = `Couldn't send right now (${err.message}). Please try again later.`;
    } finally { btn.disabled = false; }
  });
}

/** JSON with a time limit and one retry, so a stalled connection cannot leave the page loading. */
async function fetchJson(url, { timeoutMs = 8000, tries = 2 } = {}) {
  for (let n = 1; ; n++) {
    const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), timeoutMs);
    try {
      const r = await fetch(url, { signal: ctl.signal });
      if (!r.ok) throw new Error(r.status);
      return await r.json();
    } catch (e) { if (n >= tries) throw e; } finally { clearTimeout(timer); }
  }
}

async function main() {
  leadForm();
  let loading = 0;
  ["rVans", "rKwh", "rKw", "rIn", "rOut"].forEach((id) => $(id).addEventListener("input", () => points.length && roi()));
  let eu = null;
  if (window.EuropeMap && $("euMap")) {
    eu = window.EuropeMap.mount($("euMap"), { active: "DE-LU", onSelect: (zone) => {
      const sel = $("market");
      if (sel.value !== zone) { sel.value = zone; sel.dispatchEvent(new Event("change")); }
    } });
  }
  const idx = await window.GPMarkets.bind($("market"), async (zone) => {
    if (eu) eu.setActive(zone);
    const id = ++loading; // ignore answers for a market the visitor has already left
    points = []; clearRoi("Loading a year of prices…");
    try {
      const d = await window.GPMarkets.site(zone);
      if (id !== loading) return;
      TZ = d.timezone || TZ;
      hero(d); proof(d);
    } catch (e) { console.warn("site data unavailable", e); }
    try {
      const h = await fetchJson(`/data/${zone}/history.json`);
      if (id !== loading) return;
      TZ = h.timezone || TZ; points = localPoints(h);
    } catch (e) { console.warn("price history unavailable", e); }
    if (id === loading) roi();
  });
  if (eu && idx) eu.setMarkets(idx.markets);
}
document.addEventListener("DOMContentLoaded", main);
