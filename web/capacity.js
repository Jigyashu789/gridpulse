/* Capacity advisor page. */
"use strict";
(function () {
  const $ = (id) => document.getElementById(id);
  const C = window.CapacityCore;
  const FLEET_KEY = "gp_fleet_v1";
  const EXAMPLE = [
    [17, 6, 55, 11], [17, 6, 48, 11], [18, 7, 62, 11], [18, 5, 40, 11], [19, 6, 58, 11],
    [19, 8, 35, 11], [20, 6, 66, 22], [20, 7, 50, 22], [21, 5, 180, 50], [22, 6, 160, 50],
  ].map(([arrive, depart, kwh, kw], i) => ({ name: `Vehicle ${i + 1}`, arrive, depart, kwh, kw }));
  const eur = (v) => "€" + Math.round(v).toLocaleString("en-US");
  let history = null, tz = "Europe/Berlin", chart = null, runId = 0;

  function fleet() {
    try {
      const s = JSON.parse(localStorage.getItem(FLEET_KEY));
      if (s && Array.isArray(s.fleet) && s.fleet.length) return { fleet: s.fleet, grid: s.grid, saved: true };
    } catch { /* ignore */ }
    return { fleet: EXAMPLE, grid: 250, saved: false };
  }

  function localOf(ms) {
    const f = new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23", weekday: "short" });
    const o = Object.fromEntries(f.formatToParts(new Date(ms)).map((p) => [p.type, p.value]));
    const dow = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].indexOf(o.weekday);
    return { date: `${o.year}-${o.month}-${o.day}`, hour: Number(o.hour), dow };
  }

  const tick = () => new Promise((r) => setTimeout(r, 0));

  async function run() {
    if (!history) return;
    const id = ++runId;
    const { fleet: fl, saved } = fleet();
    const conn = Math.max(1, +$("conn").value || 1);
    const t = { demandEurPerKw: +$("lp").value || 0, energyCt: +$("ap").value || 0,
      capacityEurPerKw: +$("cp").value || 0, ap1Ct: +$("ap1").value || 0, overrunFactor: Math.max(1, (+$("ovr").value || 100) / 100) };
    const nights = C.buildNights(history, localOf, { maxNights: +$("nights").value, weekdaysOnly: $("weekdays").checked });
    const perYear = $("weekdays").checked ? 365 * 5 / 7 : 365;
    const kwh = fl.reduce((a, v) => a + v.kwh, 0);
    $("fleetNote").innerHTML = `${saved ? "Using the fleet from your <a href='/planner'>planner</a>" : "Using the example fleet — edit it in the <a href='/planner'>planner</a>"}: ${fl.length} vehicles, ${Math.round(kwh)} kWh per night.`;
    if (!nights.length) { $("progress").textContent = "Not enough price history."; return; }

    $("progress").textContent = "Replaying nights…"; await tick();
    const un = C.unmanaged(fl, nights, conn);
    const cands = C.candidates(fl, conn, un.peak);
    const dem = [], cap = [];
    for (let i = 0; i < cands.length; i++) {
      if (id !== runId) return; // superseded by a newer run
      dem.push(C.annualDemand(C.demandCase(fl, nights, cands[i], t), nights.length, perYear, t));
      cap.push(C.annualCapacity(C.capacityCase(fl, nights, cands[i], conn, t), nights.length, perYear, t));
      $("progress").textContent = `Optimising ${nights.length} nights × ${cands.length} options… ${Math.round((100 * (i + 1)) / cands.length)}%`;
      await tick();
    }
    $("progress").textContent = `Done: ${nights.length * cands.length * 2} night plans optimised.`;
    render(fl, nights, un, dem, cap, t, perYear, conn);
  }

  function render(fl, nights, un, dem, cap, t, perYear, conn) {
    const f = perYear / nights.length;
    const unEnergyDem = (un.wholesale + (un.kwh * t.energyCt) / 100) * f;
    const unDemand = unEnergyDem + un.peak * t.demandEurPerKw;
    const unCap = (un.wholesale + (un.kwh * t.ap1Ct) / 100) * f + un.peak * t.capacityEurPerKw;
    const feasibleD = dem.filter((d) => d.feasible), feasibleC = cap.filter((c) => c.feasible);
    const bestD = feasibleD.reduce((a, b) => (b.totalEur < a.totalEur ? b : a), feasibleD[0]);
    const bestC = feasibleC.reduce((a, b) => (b.totalEur < a.totalEur ? b : a), feasibleC[0]);
    if (un.unmet > 0.5) $("insight").innerHTML = `<span class="bad">Even plugging everything in, ${Math.round(un.unmet / nights.length)} kWh per night cannot be delivered within the ${conn} kW connection and plug-in windows.</span>`;

    $("kpis").innerHTML = [
      ["Unmanaged peak", `${Math.round(un.peak)} kW`, `charging on plug-in · ${Math.round(un.kwh / nights.length)} kWh/night`],
      ["Book (2029 model)", bestC ? `${bestC.booked} kW` : "–", bestC ? `${eur(bestC.totalEur)}/yr vs ${eur(unCap)} booking the unmanaged peak` : ""],
      ["Peak limit today", bestD ? `${bestD.limit} kW` : "–", bestD ? `${eur(bestD.totalEur)}/yr vs ${eur(unDemand)} unmanaged` : ""],
      ["Saving with GridPulse", bestC && bestD ? `${eur(Math.max(unCap - bestC.totalEur, 0))}/yr` : "–", bestD ? `2029 model · today: ${eur(unDemand - bestD.totalEur)}/yr` : ""],
    ].map(([l, v, s]) => `<div class="kpi"><div class="l">${l}</div><div class="v">${v}</div><div class="s">${s}</div></div>`).join("");

    if (bestC && bestD) {
      const peakCut = 100 * (1 - bestC.booked / un.peak);
      $("insight").innerHTML = `Smart charging lets this depot book <b>${bestC.booked} kW instead of ${Math.round(un.peak)} kW</b> (${peakCut.toFixed(0)}% less), ` +
        `accepting ${Math.round(bestC.overHours * f)} hours/yr above the booking (${Math.round(bestC.overKwh * f).toLocaleString("en-US")} kWh/yr at the higher rate, ${eur(bestC.overrunEur)}/yr) because that is cheaper than booking more. ` +
        `Booking the lowest kW is not automatically best: below the recommendation the surcharge and the dearer charging hours cost more than the capacity saved.`;
    }
    $("chartMeta").textContent = `${nights.length} real nights (${nights[0].date} – ${nights[nights.length - 1].date}), annualised`;

    const axis = { ticks: { color: "#8b98a8" }, grid: { color: "rgba(38,48,64,.5)" } };
    if (chart) chart.destroy();
    chart = new Chart($("capChart"), { type: "line",
      data: { labels: cap.map((c) => c.booked), datasets: [
        { label: "2029 capacity model: total €/yr", data: cap.map((c) => (c.feasible ? c.totalEur : null)), borderColor: "#3ccfb4", pointRadius: cap.map((c) => (c === bestC ? 6 : 2)), pointBackgroundColor: "#3ccfb4" },
        { label: "Today's demand charge: total €/yr", data: dem.map((d) => (d.feasible ? d.totalEur : null)), borderColor: "#6aa8ff", pointRadius: dem.map((d) => (d === bestD ? 6 : 2)), pointBackgroundColor: "#6aa8ff" },
        { label: "Unmanaged, 2029 model", data: cap.map(() => unCap), borderColor: "rgba(139,152,168,.7)", borderDash: [5, 4], pointRadius: 0 },
      ] },
      options: { responsive: true, maintainAspectRatio: false, animation: false, interaction: { mode: "index", intersect: false },
        plugins: { legend: { labels: { color: "#8b98a8", boxWidth: 12 } }, tooltip: { callbacks: { label: (c) => `${c.dataset.label}: ${c.raw == null ? "not feasible" : eur(c.raw)}` } } },
        scales: { x: { ...axis, title: { display: true, text: "booked capacity / peak limit (kW)", color: "#8b98a8" } }, y: { ...axis, title: { display: true, text: "€ per year", color: "#8b98a8" } } } } });

    $("table").innerHTML = `<thead><tr><th class="num">kW</th><th class="num">2029: total</th><th class="num">capacity</th><th class="num">hours above</th><th class="num">surcharge</th><th class="num">Today: total</th><th class="num">demand charge</th></tr></thead><tbody>${
      cap.map((c, i) => { const d = dem[i]; return `<tr class="${c === bestC ? "chosen" : ""}"><td class="num">${c.booked}${c === bestC ? " ✓" : ""}</td>
        <td class="num">${c.feasible ? eur(c.totalEur) : '<span class="bad">short</span>'}</td><td class="num">${eur(c.fixedEur)}</td>
        <td class="num">${Math.round(c.overHours * f)}</td><td class="num">${eur(c.overrunEur)}</td>
        <td class="num">${d.feasible ? eur(d.totalEur) : '<span class="bad">short</span>'}${d === bestD ? " ✓" : ""}</td><td class="num">${eur(d.fixedEur)}</td></tr>`; }).join("")}
      <tr class="total"><td class="num">${Math.round(un.peak)}</td><td class="num">${eur(unCap)}</td><td colspan="3">unmanaged plug-in charging</td><td class="num">${eur(unDemand)}</td><td></td></tr></tbody>`;
  }

  async function onMarket(zone) {
    try {
      const [site, hist] = await Promise.all([window.GPMarkets.site(zone),
        fetch(`data/${encodeURIComponent(zone)}/history.json`, { cache: "no-cache" }).then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); })]);
      tz = site.timezone; history = hist;
      $("meta").textContent = `${site.market_name || zone}: ${Math.round(hist.price.length / 24)} days of hourly day-ahead prices · times in ${tz}`;
      run();
    } catch (e) { $("meta").innerHTML = `<span class="err">Could not load price history (${e.message}).</span>`; }
  }

  function init() {
    const { grid } = fleet();
    if (grid) $("conn").value = Math.max(grid, 50);
    $("run").addEventListener("click", run);
    ["conn", "lp", "ap", "cp", "ap1", "ovr"].forEach((id) => $(id).addEventListener("change", run));
    ["nights", "weekdays"].forEach((id) => $(id).addEventListener("change", run));
    window.GPMarkets.bind($("market"), onMarket);
  }
  document.addEventListener("DOMContentLoaded", init);
})();
