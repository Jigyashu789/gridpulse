/* Fleet planner page. */
"use strict";
(function () {
  const $ = (id) => document.getElementById(id);
  const P = window.PlannerCore;
  const FLEET_KEY = "gp_fleet_v1";
  const COLORS = ["#3ccfb4", "#6aa8ff", "#f5b700", "#c38bff", "#ff8f6b", "#4cd27a", "#ffd166", "#5ad1e6", "#ef6f9a", "#a0c45a"];
  const EXAMPLE = {
    grid: 150,
    fleet: [
      { name: "Van 01", arrive: 17, depart: 6, kwh: 55, kw: 11 },
      { name: "Van 02", arrive: 17, depart: 6, kwh: 48, kw: 11 },
      { name: "Van 03", arrive: 18, depart: 7, kwh: 62, kw: 11 },
      { name: "Van 04", arrive: 18, depart: 5, kwh: 40, kw: 11 },
      { name: "Van 05", arrive: 19, depart: 6, kwh: 58, kw: 11 },
      { name: "Van 06", arrive: 19, depart: 8, kwh: 35, kw: 11 },
      { name: "Van 07", arrive: 20, depart: 6, kwh: 66, kw: 22 },
      { name: "Van 08", arrive: 20, depart: 7, kwh: 50, kw: 22 },
      { name: "Truck 01", arrive: 21, depart: 5, kwh: 180, kw: 50 },
      { name: "Truck 02", arrive: 22, depart: 6, kwh: 160, kw: 50 },
    ],
  };
  let fleet = [], site = null, hours = [], chart = null, lastPlan = null;

  const load = () => { try { return JSON.parse(localStorage.getItem(FLEET_KEY)); } catch { return null; } };
  const save = () => { try { localStorage.setItem(FLEET_KEY, JSON.stringify({ grid: +$("grid").value, fleet })); } catch { /* ignore */ } };
  const eur = (v) => "€" + Number(v).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  const hh = (n) => String(n).padStart(2, "0") + ":00";

  function localParts(iso, tz) {
    const f = new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23" });
    const o = Object.fromEntries(f.formatToParts(new Date(iso)).map((p) => [p.type, p.value]));
    return { date: `${o.year}-${o.month}-${o.day}`, hour: Number(o.hour) };
  }

  function buildHours() {
    const risk = $("risk").checked, tz = site.timezone;
    const h = site.horizon || [];
    if (!h.length) return [];
    const day0 = localParts(h[0].time, tz).date;
    return h.map((x) => {
      const lp = localParts(x.time, tz);
      return { time: x.time, day: lp.date === day0 ? 0 : 1, hour: lp.hour, known: x.known,
        price: !x.known && risk && x.p90 != null ? x.p90 : x.price, p50: x.price };
    });
  }

  function renderFleet() {
    const tb = $("fleet").querySelector("tbody");
    tb.innerHTML = fleet.map((v, i) => `<tr data-i="${i}">
      <td><span class="sw-dot" style="background:${COLORS[i % COLORS.length]}"></span><input class="name" data-k="name" value="${esc(v.name)}" maxlength="40"></td>
      <td><input type="number" data-k="arrive" min="0" max="23" value="${v.arrive}"><span class="unit">:00</span></td>
      <td><input type="number" data-k="depart" min="0" max="23" value="${v.depart}"><span class="unit">:00</span></td>
      <td><input type="number" data-k="kwh" min="0" step="1" value="${v.kwh}"><span class="unit">kWh</span></td>
      <td><input type="number" data-k="kw" min="0.5" step="0.5" value="${v.kw}"><span class="unit">kW</span></td>
      <td><button class="del" type="button" title="Remove" aria-label="Remove ${esc(v.name)}">×</button></td></tr>`).join("");
  }

  function readFleet() {
    fleet = [...$("fleet").querySelectorAll("tbody tr")].map((tr) => {
      const g = (k) => tr.querySelector(`[data-k=${k}]`).value;
      const clampH = (x) => Math.min(23, Math.max(0, Math.round(+x || 0)));
      return { name: g("name").trim() || "Vehicle", arrive: clampH(g("arrive")), depart: clampH(g("depart")),
        kwh: Math.max(0, +g("kwh") || 0), kw: Math.max(0.1, +g("kw") || 0.1) };
    });
  }

  function label(j, end) {
    const h = hours[j];
    let hour = h.hour + end, day = h.day;
    if (hour === 24) { hour = 0; day += 1; }
    return `${day === 0 ? "today" : day === 1 ? "tomorrow" : "day after"} ${hh(hour)}`;
  }

  function plan() {
    if (!site) return;
    readFleet(); save();
    hours = buildHours();
    const grid = Math.max(1, +$("grid").value || 1);
    if (!fleet.length || !hours.length) { $("kpis").innerHTML = ""; return; }
    const opt = P.optimise(fleet, hours, grid);
    const base = P.plugIn(fleet, hours, grid);
    const unlimited = P.plugIn(fleet, hours, 1e9);
    // Report costs at P50 (published prices tonight) even when planning risk-averse.
    const at50 = (pl) => pl.per.reduce((t, p) => t + p.row.reduce((s, kw, j) => s + (kw * hours[j].p50) / 1000, 0), 0);
    const cOpt = at50(opt), cBase = at50(base);
    // Compare at equal energy: plug-in charging can leave vehicles short when the limit binds.
    const baseShort = base.unmet - opt.unmet > 0.05;
    const avgOpt = opt.kwh ? cOpt / opt.kwh : 0, avgBase = base.kwh ? cBase / base.kwh : 0;
    const saving = baseShort ? (avgBase - avgOpt) * opt.kwh : cBase - cOpt;
    const pct = avgBase > 0 ? (100 * (avgBase - avgOpt)) / avgBase : 0;
    lastPlan = opt;

    $("kpis").innerHTML = [
      ["Optimised cost", eur(cOpt), `${(opt.kwh / 1000).toFixed(2)} MWh · ${(avgOpt * 1000).toFixed(0)} €/MWh avg`],
      ["Charging on plug-in", eur(cBase), baseShort
        ? `<span class="bad">${(base.unmet - opt.unmet).toFixed(0)} kWh left undelivered</span>`
        : `${(avgBase * 1000).toFixed(0)} €/MWh avg · first come first served`],
      ["Saving tonight", `<span class="${saving >= 0 ? "ok" : "bad"}">${eur(saving)}</span>`,
        `${pct.toFixed(1)}%${baseShort ? " at equal energy" : ""} · ≈ ${eur(saving * 365).replace(/\.\d+$/, "")}/year`],
      ["Peak depot load", `${opt.peakKw.toFixed(0)} kW`, `limit ${grid} kW · unmanaged plug-in ${unlimited.peakKw.toFixed(0)} kW`],
    ].map(([l, v, s]) => `<div class="kpi"><div class="l">${l}</div><div class="v">${v}</div><div class="s">${s}</div></div>`).join("");

    const short = opt.per.filter((p) => p.unmet > 0.05);
    const warn = [];
    if (short.length) warn.push(`Not enough charging time or grid capacity for: ${short.map((p) => `${esc(p.name)} (${p.unmet.toFixed(1)} kWh short)`).join(", ")}. Raise the grid limit, the charger power or the plug-in window.`);
    if (unlimited.peakKw > grid + 0.5) warn.push(`Without load management, plugging everything in at once would draw ${unlimited.peakKw.toFixed(0)} kW, above your ${grid} kW connection.`);
    $("warn").innerHTML = warn.join(" ");

    drawChart(opt, grid);
    renderPerVehicle(opt);
    const known = hours.filter((h) => h.known).length;
    $("loadNote").textContent = `${known} hours tonight at published day-ahead prices, ${hours.length - known} hours tomorrow at the ${$("risk").checked ? "pessimistic P90" : "P50"} forecast.`;
  }

  function drawChart(opt, grid) {
    const labels = hours.map((h) => hh(h.hour));
    const ds = opt.per.map((p, i) => ({ type: "bar", label: p.name, data: p.row, backgroundColor: COLORS[i % COLORS.length], stack: "load", yAxisID: "y" }));
    ds.push({ type: "line", label: "Grid limit (kW)", data: hours.map(() => grid), borderColor: "#ff6b6b", borderDash: [6, 4], borderWidth: 1.5, pointRadius: 0, yAxisID: "y" });
    ds.push({ type: "line", label: "Price (€/MWh)", data: hours.map((h) => h.p50), borderColor: "#f5b700", borderWidth: 2, pointRadius: 0, yAxisID: "y2",
      segment: { borderDash: (c) => (hours[c.p1DataIndex] && !hours[c.p1DataIndex].known ? [4, 3] : undefined) } });
    const axis = { ticks: { color: "#8b98a8", maxRotation: 0, autoSkip: true, maxTicksLimit: 18 }, grid: { color: "rgba(38,48,64,.5)" } };
    if (chart) chart.destroy();
    chart = new Chart($("loadChart"), {
      data: { labels, datasets: ds },
      options: { responsive: true, maintainAspectRatio: false, animation: false, interaction: { mode: "index", intersect: false },
        plugins: { legend: { display: opt.per.length <= 12, labels: { color: "#8b98a8", boxWidth: 10 } },
          tooltip: { filter: (it) => it.raw !== 0, callbacks: { title: (it) => label(it[0].dataIndex, 0) } } },
        scales: { x: { ...axis, stacked: true }, y: { ...axis, stacked: true, title: { display: true, text: "kW", color: "#8b98a8" } },
          y2: { position: "right", ticks: { color: "#8b98a8" }, grid: { display: false }, title: { display: true, text: "€/MWh", color: "#8b98a8" } } } },
    });
  }

  function renderPerVehicle(opt) {
    const rows = opt.per.map((p, i) => `<tr>
      <td><span class="sw-dot" style="background:${COLORS[i % COLORS.length]}"></span>${esc(p.name)}</td>
      <td>${p.first == null ? "–" : label(p.first, 0)}</td><td>${p.last == null ? "–" : label(p.last, 1)}</td>
      <td class="num">${p.kwh.toFixed(1)}${p.unmet > 0.05 ? ` <span class="bad">(−${p.unmet.toFixed(1)})</span>` : ""}</td>
      <td class="num">${p.avgPrice == null ? "–" : p.avgPrice.toFixed(1)}</td><td class="num">${eur(p.cost)}</td></tr>`).join("");
    $("perVehicle").innerHTML = `<thead><tr><th>Vehicle</th><th>Starts</th><th>Done by</th><th class="num">kWh</th><th class="num">Avg €/MWh</th><th class="num">Cost</th></tr></thead>
      <tbody>${rows}<tr class="total"><td>Total</td><td></td><td></td><td class="num">${opt.kwh.toFixed(1)}</td>
      <td class="num">${opt.kwh ? ((opt.cost / opt.kwh) * 1000).toFixed(1) : "–"}</td><td class="num">${eur(opt.cost)}</td></tr></tbody>`;
  }

  function downloadCsv() {
    if (!lastPlan) return;
    const blob = new Blob([P.toCsv(lastPlan, hours, label)], { type: "text/csv" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `gridpulse-plan-${site.bidding_zone}-${site.forecast.market_day}.csv`;
    a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  async function onMarket(zone) {
    try {
      site = await window.GPMarkets.site(zone);
      $("meta").textContent = `${site.market_name || zone}: tonight from 12:00 at published day-ahead prices, tomorrow (${site.forecast.market_day}) at forecast prices · times in ${site.timezone}`;
      plan();
    } catch (e) { $("meta").innerHTML = `<span class="err">Could not load prices (${e.message}).</span>`; }
  }

  function init() {
    const saved = load();
    fleet = saved && Array.isArray(saved.fleet) && saved.fleet.length ? saved.fleet : EXAMPLE.fleet.map((v) => ({ ...v }));
    if (saved && saved.grid) $("grid").value = saved.grid;
    renderFleet();
    $("fleet").addEventListener("input", plan);
    $("fleet").addEventListener("click", (e) => {
      if (!e.target.classList.contains("del")) return;
      readFleet(); fleet.splice(+e.target.closest("tr").dataset.i, 1); renderFleet(); plan();
    });
    $("addVehicle").addEventListener("click", () => {
      readFleet(); const n = fleet.length + 1;
      fleet.push({ name: `Vehicle ${String(n).padStart(2, "0")}`, arrive: 18, depart: 6, kwh: 50, kw: 11 });
      renderFleet(); plan();
    });
    $("example").addEventListener("click", () => { fleet = EXAMPLE.fleet.map((v) => ({ ...v })); $("grid").value = EXAMPLE.grid; renderFleet(); plan(); });
    ["grid", "risk"].forEach((id) => $(id).addEventListener("input", plan));
    $("csv").addEventListener("click", downloadCsv);
    window.GPMarkets.bind($("market"), onMarket);
  }
  document.addEventListener("DOMContentLoaded", init);
})();
