/* Solar + Battery Advisor page. */
"use strict";
const $ = (id) => document.getElementById(id);
const S = window.GPSolar;
const eur = (v) => (v == null || !isFinite(v) ? "–" : (v < 0 ? "−€" : "€") + Math.abs(Math.round(v)).toLocaleString("en-GB"));
const kwh = (v) => Math.round(v).toLocaleString("en-GB") + " kWh";
let markets = null, last = null;

function formCfg() {
  const f = new FormData($("cfg"));
  const n = (k) => Number(f.get(k));
  return {
    lat: n("lat"), lon: n("lon"), roofKwp: n("roofKwp"), angle: n("angle"), aspect: n("aspect"),
    vehicles: n("vehicles"), kwhPerVehicle: n("kwhPerVehicle"), chargerKw: n("chargerKw"),
    daysPerWeek: n("daysPerWeek"), plugIn: n("plugIn"), depart: n("depart"),
    siteKwhPerDay: n("siteKwhPerDay"), feesPerKwh: n("feesPerKwh"), exportMode: f.get("exportMode"),
    exportFixed: n("exportFixed"), pvCostPerKwp: n("pvCostPerKwp"),
    batteryCostPerKwh: n("batteryCostPerKwh"), omPerKwpYear: n("omPerKwpYear"),
  };
}

function setLocation(zone) {
  const m = markets && markets.markets.find((x) => x.zone === zone);
  if (!m || m.lat == null) return;
  $("cfg").lat.value = m.lat.toFixed(2); $("cfg").lon.value = m.lon.toFixed(2);
}

async function solarProfile(cfg, hist) {
  const q = new URLSearchParams({ lat: cfg.lat, lon: cfg.lon, angle: cfg.angle, aspect: cfg.aspect, loss: 14 });
  try {
    const r = await fetch(`/api/pvgis?${q}`);
    const j = await r.json().catch(() => ({}));
    if (!r.ok) {
      const d = String(j.detail || "");
      throw new Error(/unavailab/i.test(d) ? "the EU PVGIS service is temporarily down for maintenance" : (j.error || r.status));
    }
    return j;
  } catch (err) {
    console.warn("PVGIS unavailable, using approximate profile:", err.message);
    return { ...S.profileFromMarket(hist, cfg.lat), error: err.message };
  }
}

function showOption(o, sim, cfg) {
  $("bestLabel").textContent = last && o === last.sw.best ? "Best size for your depot" : "Selected size";
  $("bestTitle").textContent = o.batteryKwh
    ? `${o.kwp} kWp solar + ${o.batteryKwh} kWh battery` : `${o.kwp} kWp solar, no battery`;
  $("kCapex").textContent = eur(o.capex);
  $("kSaving").textContent = eur(o.annualSaving);
  $("kPayback").textContent = o.payback ? `${o.payback.toFixed(1)} years` : "doesn't pay back";
  $("kNpv").textContent = eur(o.npv);
  const fleetSun = sim.fleetFromSolar + sim.fleetFromBattery;
  $("flows").innerHTML = [
    ["Solar produced", kwh(sim.pvKwh)],
    ["Used on site", `${kwh(sim.pvUsed)} (${Math.round(100 * sim.selfConsumption)}%)`],
    ["Into the vans", `${kwh(fleetSun)} (${Math.round(100 * fleetSun / Math.max(1, sim.fleetKwh))}% of fleet energy)`],
    ["Sold to the grid", kwh(sim.exported)],
  ].map(([k, v]) => `<div><span class="k">${k}</span><b>${v}</b></div>`).join("");
  const mx = Math.max(...sim.monthlySaving.map(Math.abs), 1);
  const names = ["J", "F", "M", "A", "M", "J", "J", "A", "S", "O", "N", "D"];
  $("months").innerHTML = sim.monthlySaving.map((v, i) =>
    `<div class="mb" title="${names[i]}: ${eur(v)}"><i style="height:${Math.max(1, (Math.abs(v) / mx) * 100)}%" class="${v < 0 ? "neg" : ""}"></i><span>${names[i]}</span></div>`).join("");
  const zoneName = $("market").selectedOptions[0]?.textContent || "";
  $("leadMessage").value = [
    `Depot in ${zoneName} (${cfg.lat}, ${cfg.lon}).`,
    `Fleet: ${cfg.vehicles} vehicles x ${cfg.kwhPerVehicle} kWh, plug-in ${cfg.plugIn}:00-${cfg.depart}:00, ${cfg.daysPerWeek} days/week. Building ${cfg.siteKwhPerDay} kWh/day.`,
    `GridPulse sizing: ${$("bestTitle").textContent}, investment ${eur(o.capex)}, saving ${eur(o.annualSaving)}/yr, payback ${o.payback ? o.payback.toFixed(1) + " yrs" : "n/a"}.`,
  ].join("\n");
}

async function run(e) {
  e.preventDefault();
  const cfg = formCfg(), zone = $("market").value;
  const btn = $("run"); btn.disabled = true; $("status").className = "fine"; $("status").textContent = "Fetching your roof's solar yield and a year of prices…";
  try {
    const hr = await fetch(`/data/${zone}/history.json`);
    if (!hr.ok) throw new Error(`price history ${hr.status}`);
    const hist = await hr.json();
    if (!hist.price || !hist.price.length) throw new Error("no price history for this market");
    const pv = await solarProfile(cfg, hist);
    const prep = S.prepare(hist);
    const sw = S.sweep(prep, pv, cfg, cfg.roofKwp);
    last = { prep, pv, cfg, sw };
    renderTable(sw);
    const best = sw.best;
    showOption(best, S.simulate(prep, pv, { ...cfg, kwp: best.kwp, batteryKwh: best.batteryKwh }), cfg);
    $("bestNote").textContent = best.npv > 0
      ? `Best of ${sw.options.length} sizes by value over 20 years. Solar yield here: ${pv.annual_kwh_per_kwp} kWh per kWp per year.`
      : `None of the ${sw.options.length} sizes pays for itself at these prices and costs. Try lower installed costs or check the fees on your bill.`;
    $("source").textContent = pv.approximate
      ? `⚠ PVGIS was unavailable (${pv.error}); solar yield is approximated from the market's sunshine and your latitude. Try again later for a site-specific result.`
      : `Solar: ${pv.source}, ${pv.years ? pv.years[0] + "–" + pv.years[pv.years.length - 1] : ""}${pv.radiation_db ? ", " + pv.radiation_db : ""}. Prices: last 365 days, ${zoneName()}.`;
    $("empty").hidden = true; $("out").hidden = false;
    $("status").textContent = "";
  } catch (err) {
    $("status").className = "fine err"; $("status").textContent = `Couldn't calculate (${err.message}).`;
  } finally { btn.disabled = false; }
}

function zoneName() { return $("market").selectedOptions[0]?.textContent || ""; }

function renderTable(sw) {
  const rows = [...sw.options].sort((a, b) => b.npv - a.npv);
  $("options").querySelector("tbody").innerHTML = rows.map((o, i) =>
    `<tr data-i="${i}" class="${o === sw.best ? "on" : ""}"><td>${o.kwp} kWp</td><td>${o.batteryKwh ? o.batteryKwh + " kWh" : "–"}</td><td>${eur(o.capex)}</td><td>${eur(o.annualSaving)}</td><td>${o.payback ? o.payback.toFixed(1) + " y" : "–"}</td><td class="${o.npv < 0 ? "neg" : ""}">${eur(o.npv)}</td><td>${Math.round(100 * o.selfConsumption)}%</td></tr>`).join("");
  $("options").querySelectorAll("tbody tr").forEach((tr) => tr.addEventListener("click", () => {
    const o = rows[+tr.dataset.i];
    $("options").querySelectorAll("tr.on").forEach((x) => x.classList.remove("on")); tr.classList.add("on");
    showOption(o, S.simulate(last.prep, last.pv, { ...last.cfg, kwp: o.kwp, batteryKwh: o.batteryKwh }), last.cfg);
  }));
}

function leadForm() {
  const form = $("leadForm"), msg = $("leadMsg");
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const btn = form.querySelector("button"); btn.disabled = true; msg.className = "fine"; msg.textContent = "Sending…";
    const body = Object.fromEntries(new FormData(form).entries());
    body.source = "solar";
    try {
      const r = await fetch("/api/lead", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || r.status);
      form.reset(); msg.className = "fine ok"; msg.textContent = "Thanks, we'll be in touch within two working days.";
    } catch (err) {
      msg.className = "fine err"; msg.textContent = `Couldn't send right now (${err.message}). Please try again later.`;
    } finally { btn.disabled = false; }
  });
}

document.addEventListener("DOMContentLoaded", async () => {
  $("cfg").addEventListener("submit", run);
  leadForm();
  $("locate").addEventListener("click", () => {
    if (!navigator.geolocation) return;
    navigator.geolocation.getCurrentPosition((p) => {
      $("cfg").lat.value = p.coords.latitude.toFixed(2); $("cfg").lon.value = p.coords.longitude.toFixed(2);
    });
  });
  try {
    markets = await window.GPMarkets.index();
    await window.GPMarkets.bind($("market"), setLocation);
    setLocation($("market").value);
  } catch (err) {
    $("status").className = "fine err"; $("status").textContent = `Couldn't load markets (${err.message}).`;
  }
});
