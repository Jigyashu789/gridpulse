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
  const est = window.GPMarkets.estimateNote(f);
  $("hDay").textContent = "· " + f.market_day + (when.stale ? " · today's update is delayed" : "")
    + (est ? " · " + est : "");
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

/* Replay each recent night at actual prices: charge-on-plug-in vs cheapest hours before departure. */
function roi(d) {
  const m = d.market; if (!m || !m.time || !m.time.length) return;
  const vans = +$("rVans").value, kwh = +$("rKwh").value, kw = +$("rKw").value;
  const hin = +$("rIn").value, hout = +$("rOut").value;
  const windowLen = 24 - hin + hout, need = kwh / kw;
  if (!(vans > 0 && kwh > 0 && kw > 0) || need > windowLen + 1e-9) {
    $("rYear").textContent = "–";
    $("rPct").textContent = `${kwh} kWh at ${kw} kW needs ${need.toFixed(1)} h but the vans are parked ${windowLen} h.`;
    return;
  }
  const byTime = m.time.map((t, i) => ({ t, ...parts(t), price: m.price[i] }));
  const days = [...new Set(byTime.map((x) => x.day))].sort();
  const nights = [];
  for (let k = 0; k < days.length - 1; k++) {
    const win = byTime.filter((x) => (x.day === days[k] && x.hour >= hin) || (x.day === days[k + 1] && x.hour < hout));
    if (win.length !== windowLen || win.some((x) => x.price == null)) continue;
    const prices = win.map((x) => x.price);
    const alloc = (order) => { let rem = kwh; const a = new Array(prices.length).fill(0);
      for (const i of order) { if (rem <= 1e-9) break; a[i] = Math.min(kw, rem); rem -= a[i]; } return a; };
    const cost = (a) => a.reduce((t, k, i) => t + (k / 1000) * prices[i], 0) * vans;
    const dumb = cost(alloc(prices.map((_, i) => i)));
    const smart = cost(alloc(prices.map((p, i) => [p, i]).sort((a, b) => a[0] - b[0]).map((x) => x[1])));
    nights.push({ label: days[k].slice(5), dumb, smart });
  }
  if (!nights.length) return;
  const avg = (f) => nights.reduce((t, n) => t + f(n), 0) / nights.length;
  const dumb = avg((n) => n.dumb), smart = avg((n) => n.smart);
  $("rYear").textContent = eur((dumb - smart) * 365);
  $("rPct").textContent = `${(100 * (dumb - smart) / dumb).toFixed(0)}% lower energy cost · ${(vans * kwh / 1000 * 365).toFixed(0)} MWh/year`;
  $("rDumb").textContent = eur(dumb); $("rSmart").textContent = eur(smart);
  $("roiBasis").textContent = `Replayed on ${nights.length} real nights, ${nights[0].label} – ${nights[nights.length - 1].label}`;
  draw("roiChart", { type: "bar", data: { labels: nights.map((n) => n.label), datasets: [
    { label: "Charging on plug-in", data: nights.map((n) => n.dumb), backgroundColor: "rgba(139,152,168,.5)" },
    { label: "GridPulse schedule", data: nights.map((n) => n.smart), backgroundColor: "#3ccfb4" },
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

async function main() {
  leadForm();
  let current = null;
  ["rVans", "rKwh", "rKw", "rIn", "rOut"].forEach((id) => $(id).addEventListener("input", () => current && roi(current)));
  let eu = null;
  if (window.EuropeMap && $("euMap")) {
    eu = window.EuropeMap.mount($("euMap"), { active: "DE-LU", onSelect: (zone) => {
      const sel = $("market");
      if (sel.value !== zone) { sel.value = zone; sel.dispatchEvent(new Event("change")); }
    } });
  }
  const idx = await window.GPMarkets.bind($("market"), async (zone) => {
    if (eu) eu.setActive(zone);
    try {
      const d = await window.GPMarkets.site(zone);
      TZ = d.timezone || TZ; current = d;
      hero(d); proof(d); roi(d);
    } catch (e) { console.warn("site data unavailable", e); }
  });
  if (eu && idx) eu.setMarkets(idx.markets);
}
document.addEventListener("DOMContentLoaded", main);
