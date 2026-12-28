/* GridPulse Feed page: live preview of a market's feed, copy-paste setup, access form. */
"use strict";
const $ = (id) => document.getElementById(id);
const F = window.GPFeed;
let feed = null;

const fmt = (v, d = 3) => (v == null ? "–" : v.toFixed(d));
const hhmm = (iso, tz) => new Date(iso).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: tz });
const dayHour = (iso, tz) => new Date(iso).toLocaleString("en-GB", { weekday: "short", hour: "2-digit", minute: "2-digit", timeZone: tz });

function renderBars(rates, best, tz) {
  const el = $("bars");
  const now = Date.now();
  const shown = rates.filter((r) => Date.parse(r.end) > now - 3600e3);
  if (!shown.length) { el.innerHTML = '<p class="fine">No upcoming hours in this feed yet.</p>'; return; }
  const vals = shown.flatMap((r) => [r.value, r.p10, r.p90]).filter((v) => v != null);
  const lo = Math.min(0, ...vals), hi = Math.max(...vals, 0.0001);
  const y = (v) => ((v - lo) / (hi - lo)) * 100;
  const base = y(0);
  const inBest = (r) => best && Date.parse(r.start) >= Date.parse(best.start) && Date.parse(r.end) <= Date.parse(best.end);
  el.innerHTML = shown.map((r) => {
    const top = Math.max(y(r.value), base), bottom = Math.min(y(r.value), base);
    const band = r.p10 != null && r.p90 != null
      ? `<i class="band" style="bottom:${y(Math.min(r.p10, r.p90))}%;height:${Math.max(1, y(Math.max(r.p10, r.p90)) - y(Math.min(r.p10, r.p90)))}%"></i>` : "";
    const cls = [r.type === "forecast" ? "fc" : "pub", inBest(r) ? "best" : "",
      Date.parse(r.start) <= now && now < Date.parse(r.end) ? "now" : ""].join(" ");
    return `<div class="bar ${cls}" title="${dayHour(r.start, tz)} · ${fmt(r.value, 4)} €/kWh${r.type === "forecast" ? " (forecast)" : ""}">${band}<i class="v" style="bottom:${bottom}%;height:${Math.max(0.8, top - bottom)}%"></i></div>`;
  }).join("");
}

function renderCalc() {
  if (!feed) return;
  const kwh = Math.max(1, +$("kwh").value || 0), kw = Math.max(1, +$("kw").value || 0);
  const r = F.savingVsNow(feed.rates, kwh, kw);
  const tz = feed.timezone;
  if (!r) { $("calcOut").textContent = "Not enough upcoming hours in the feed to compare."; return; }
  const when = `${dayHour(r.best.start, tz)}–${hhmm(r.best.end, tz)}`;
  $("calcOut").innerHTML = r.saving > 0.005
    ? `Charge <b>${when}</b> instead of now: <b>€${r.saving.toFixed(2)}</b> less at wholesale prices (${(r.nowAvg * 100).toFixed(1)} → ${(r.best.avg * 100).toFixed(1)} ct/kWh)${r.best.includesForecast ? ", partly based on tomorrow's forecast" : ""}.`
    : `Now is already about the cheapest time to charge ${kwh} kWh (${(r.nowAvg * 100).toFixed(1)} ct/kWh).`;
}

async function load(zone) {
  const s = F.snippets(zone, location.origin.startsWith("http") ? location.origin : F.SITE);
  $("evcc").textContent = s.evcc; $("ha").textContent = s.ha; $("curl").textContent = s.curl;
  try {
    const r = await fetch(`/feed/v1/${zone}.json`, { cache: "no-store" });
    if (!r.ok) throw new Error(r.status);
    feed = await r.json();
  } catch (err) {
    feed = null;
    $("bars").innerHTML = `<p class="fine err">Feed for this market isn't available right now (${err.message}).</p>`;
    return;
  }
  const tz = feed.timezone;
  $("issued").textContent = `updated ${new Date(feed.issued_at).toUTCString().slice(5, 22)} UTC`;
  const cur = F.currentRate(feed.rates);
  $("nowPrice").textContent = cur ? fmt(cur.value, 4) : "–";
  const best = F.cheapestFrom(feed.rates, 3);
  $("best3").textContent = best ? `${dayHour(best.start, tz)}–${hhmm(best.end, tz)}` : "–";
  $("best3avg").textContent = best ? `avg ${fmt(best.avg, 4)} €/kWh` : "";
  const est = $("estimate");
  est.hidden = !feed.estimated;
  est.textContent = feed.estimated ? "⚠ Market data is delayed: recent prices are estimated and the forecast is less accurate than usual." : "";
  renderBars(feed.rates, best, tz);
  renderCalc();
}

function copyButtons() {
  document.querySelectorAll(".copy").forEach((b) => b.addEventListener("click", async () => {
    const text = $(b.dataset.copy).textContent;
    try { await navigator.clipboard.writeText(text); b.textContent = "Copied"; }
    catch { b.textContent = "Select & copy"; }
    setTimeout(() => { b.textContent = "Copy"; }, 1800);
  }));
}

function leadForm() {
  const form = $("leadForm"), msg = $("leadMsg");
  document.querySelectorAll("[data-plan]").forEach((a) => a.addEventListener("click", () => { form.plan.value = a.dataset.plan; }));
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const btn = form.querySelector("button"); btn.disabled = true; msg.className = "fine"; msg.textContent = "Sending…";
    const body = Object.fromEntries(new FormData(form).entries());
    body.source = "feed";
    try {
      const r = await fetch("/api/lead", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || r.status);
      form.reset(); msg.className = "fine ok"; msg.textContent = "Thanks, we'll get back to you within two working days.";
    } catch (err) {
      msg.className = "fine err"; msg.textContent = `Couldn't send right now (${err.message}). Please try again later.`;
    } finally { btn.disabled = false; }
  });
}

document.addEventListener("DOMContentLoaded", async () => {
  copyButtons(); leadForm();
  ["kwh", "kw"].forEach((id) => $(id).addEventListener("input", renderCalc));
  try {
    await window.GPMarkets.bind($("market"), load);
    await load($("market").value);
  } catch (err) {
    $("bars").innerHTML = `<p class="fine err">Couldn't load markets (${err.message}).</p>`;
  }
  setInterval(() => { if (feed) { renderBars(feed.rates, F.cheapestFrom(feed.rates, 3), feed.timezone); renderCalc(); } }, 60e3);
});
