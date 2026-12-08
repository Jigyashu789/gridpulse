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
  let fleet = [], site = null, hours = [], chart = null, lastPlan = null, riskChart = null, lastSummary = null;
  const A = window.AssistantCore;
  let chat = [], llm = true;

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
    const tz = site.timezone;
    const h = site.horizon || [];
    if (!h.length) return [];
    const day0 = localParts(h[0].time, tz).date;
    return h.map((x) => {
      const lp = localParts(x.time, tz);
      return { time: x.time, day: lp.date === day0 ? 0 : 1, hour: lp.hour, known: x.known,
        price: x.price, p50: x.price, p10: x.p10 ?? x.price, p90: x.p90 ?? x.price };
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
    const paths = site.risk && site.risk.error_paths && site.risk.error_paths.length ? site.risk.error_paths : null;
    let opt, frontier = null, chosen = null;
    if (paths) {
      frontier = P.riskFrontier(fleet, hours, grid, paths);
      chosen = P.pickPlan(frontier, $("risk").value);
      opt = chosen.plan;
    } else {
      opt = P.optimise(fleet, hours, grid);
    }
    const base = P.plugIn(fleet, hours, grid);
    const unlimited = P.plugIn(fleet, hours, 1e9);
    // Expected costs: over the price scenarios when available, otherwise at the P50 forecast.
    const scen = paths ? P.scenarioPrices(hours, paths) : null;
    const at50 = (pl) => pl.per.reduce((t, p) => t + p.row.reduce((s, kw, j) => s + (kw * hours[j].p50) / 1000, 0), 0);
    const expected = (pl) => (scen ? P.costStats(pl, scen).mean : at50(pl));
    const cOpt = expected(opt), cBase = expected(base);
    const range = chosen ? ` · 80%: ${eur(chosen.p10)}–${eur(chosen.p90)}` : "";
    // Compare at equal energy: plug-in charging can leave vehicles short when the limit binds.
    const baseShort = base.unmet - opt.unmet > 0.05;
    const avgOpt = opt.kwh ? cOpt / opt.kwh : 0, avgBase = base.kwh ? cBase / base.kwh : 0;
    const saving = baseShort ? (avgBase - avgOpt) * opt.kwh : cBase - cOpt;
    const pct = avgBase > 0 ? (100 * (avgBase - avgOpt)) / avgBase : 0;
    lastPlan = opt;

    $("kpis").innerHTML = [
      [scen ? "Expected cost" : "Optimised cost", eur(cOpt), `${(opt.kwh / 1000).toFixed(2)} MWh · ${(avgOpt * 1000).toFixed(0)} €/MWh avg${range}`],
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

    lastSummary = {
      market: site.bidding_zone, grid_limit_kw: grid, risk_preference: $("risk").value,
      expected_cost_eur: +cOpt.toFixed(2), plug_in_cost_eur: +cBase.toFixed(2), saving_eur: +saving.toFixed(2), saving_pct: +pct.toFixed(1),
      cost_range_80_eur: chosen ? [+chosen.p10.toFixed(2), +chosen.p90.toFixed(2)] : null,
      peak_kw: +opt.peakKw.toFixed(1), unmanaged_peak_kw: +unlimited.peakKw.toFixed(1),
      vehicles: opt.per.map((p) => ({ name: p.name, kwh: +p.kwh.toFixed(1), short_kwh: +p.unmet.toFixed(1),
        starts: p.first == null ? null : label(p.first, 0), done_by: p.last == null ? null : label(p.last, 1),
        avg_price_eur_mwh: p.avgPrice == null ? null : +p.avgPrice.toFixed(1) })),
    };
    drawChart(opt, grid);
    renderPerVehicle(opt);
    renderRisk(frontier, chosen, base, paths);
    const known = hours.filter((h) => h.known).length;
    $("loadNote").textContent = `${known} hours tonight at published day-ahead prices, ${hours.length - known} hours tomorrow at forecast prices (line dashed).`;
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

  function renderRisk(frontier, chosen, base, paths) {
    const card = $("riskCard");
    if (!frontier) { card.style.display = "none"; return; }
    card.style.display = "";
    const scen = P.scenarioPrices(hours, paths);
    const b = P.costStats(base, scen);
    const label = { 0: "Cheapest on forecast", 0.25: "", 0.5: "", 0.75: "", 1: "Plan on P90", 1.5: "Very cautious" };
    $("frontier").innerHTML = `<thead><tr><th>Plan</th><th class="num">Expected</th><th class="num">80% range</th><th class="num">Worst 10% avg</th></tr></thead><tbody>${
      frontier.map((c) => `<tr class="${c === chosen ? "chosen" : ""}"><td>risk weight ${c.lambda}${label[c.lambda] ? ` · ${label[c.lambda]}` : ""}${c === chosen ? " ✓" : ""}</td>
        <td class="num">${eur(c.mean)}</td><td class="num">${eur(c.p10)} – ${eur(c.p90)}</td><td class="num">${eur(c.cvar)}</td></tr>`).join("")}
      <tr class="total"><td>Charging on plug-in</td><td class="num">${eur(b.mean)}</td><td class="num">${eur(b.p10)} – ${eur(b.p90)}</td><td class="num">${eur(b.cvar)}</td></tr></tbody>`;
    const cal = site.risk.calibration || {};
    $("riskMeta").textContent = `${paths.length} price scenarios from this market's backtest`;
    $("riskNote").innerHTML = `Scenarios replay whole days of past forecast errors, scaled to tomorrow's P10–P90 band, so hours move together like real forecast misses. Tonight's hours are already priced and carry no risk. ` +
      (cal.coverage_80 != null ? `Checked on ${cal.days} held-out days: the realised cost fell inside the predicted 80% range <b>${Math.round(100 * cal.coverage_80)}%</b> of the time.` : "");
    // distribution chart: chosen plan vs plug-in
    const all = [...chosen.costs, ...b.costs];
    const lo = Math.min(...all), hi = Math.max(...all), nb = 12, w = (hi - lo) / nb || 1;
    const hist = (cs) => { const h = new Array(nb).fill(0); cs.forEach((c) => h[Math.min(nb - 1, Math.floor((c - lo) / w))]++); return h; };
    const axis = { ticks: { color: "#8b98a8", maxRotation: 0 }, grid: { color: "rgba(38,48,64,.5)" } };
    if (riskChart) riskChart.destroy();
    riskChart = new Chart($("riskChart"), { type: "bar",
      data: { labels: Array.from({ length: nb }, (_, i) => "€" + Math.round(lo + (i + 0.5) * w)), datasets: [
        { label: "GridPulse plan", data: hist(chosen.costs), backgroundColor: "#3ccfb4" },
        { label: "Charging on plug-in", data: hist(b.costs), backgroundColor: "rgba(139,152,168,.5)" }] },
      options: { responsive: true, maintainAspectRatio: false, animation: false,
        plugins: { legend: { labels: { color: "#8b98a8", boxWidth: 10 } } },
        scales: { x: { ...axis, title: { display: true, text: "cost tonight + tomorrow", color: "#8b98a8" } }, y: { ...axis, title: { display: true, text: "scenarios", color: "#8b98a8" } } } } });
  }

  function downloadOcpp(version) {
    if (!lastPlan) return;
    const blob = new Blob([JSON.stringify(P.toOcpp(lastPlan, hours, version), null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `gridpulse-ocpp${version.replace(/\./g, "")}-${site.bidding_zone}-${site.forecast.market_day}.json`;
    a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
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

  /* ------------------------------------------------------------ assistant */
  function priceOutlook() {
    const h = site.forecast.hours.map((x) => ({ t: x.time, p: x.p50, band: x.p90 - x.p10 }));
    const tz = site.timezone, hh2 = (iso) => hh(localParts(iso, tz).hour);
    const sorted = [...h].sort((a, b) => a.p - b.p);
    const known = (site.horizon || []).filter((x) => x.known);
    return { market: site.bidding_zone, market_day: site.forecast.market_day, unit: "EUR/MWh",
      average_p50: +(h.reduce((a, b) => a + b.p, 0) / h.length).toFixed(1),
      cheapest_hours: sorted.slice(0, 3).map((x) => ({ hour: hh2(x.t), p50: x.p })),
      most_expensive_hours: sorted.slice(-3).reverse().map((x) => ({ hour: hh2(x.t), p50: x.p })),
      typical_uncertainty_p10_p90: +(h.reduce((a, b) => a + b.band, 0) / h.length).toFixed(0),
      tonight_published_min: known.length ? Math.min(...known.map((x) => x.price)) : null,
      recent_avg_14d: (() => { const m = (site.market && site.market.price || []).filter((v) => v != null); return m.length ? +(m.reduce((a, b) => a + b, 0) / m.length).toFixed(1) : null; })(),
      drivers: site.drivers || null,
      briefing: site.forecast.briefing ? site.forecast.briefing.text : null };
  }

  function stateNow() {
    readFleet();
    return { fleet: fleet.map((v) => ({ ...v })), grid: +$("grid").value, risk: $("risk").value, market: site ? site.bidding_zone : null };
  }

  async function applyState(s) {
    fleet = s.fleet; renderFleet();
    $("grid").value = s.grid; $("risk").value = s.risk;
    if (site && s.market && s.market !== site.bidding_zone) {
      $("market").value = s.market; window.GPMarkets.remember(s.market);
      await onMarket(s.market);
    } else plan();
  }

  function say(role, text, tools) {
    const div = document.createElement("div");
    div.className = `msg ${role}`;
    div.textContent = text;
    if (tools && tools.length) { const t = document.createElement("span"); t.className = "tools"; t.textContent = "⚙ " + tools.join(" · "); div.appendChild(t); }
    $("chat").appendChild(div); $("chat").scrollTop = $("chat").scrollHeight;
    return div;
  }

  async function runTool(name, args, s) {
    if (name === "get_plan_summary") { await applyState(s); return lastSummary; }
    if (name === "get_price_outlook") return priceOutlook();
    const r = A.execute(s, name, args);
    await applyState(s);
    return r;
  }

  function fmtSummary(x) {
    const short = x.vehicles.filter((v) => v.short_kwh > 0.05);
    return `Expected cost ${eur(x.expected_cost_eur)} vs ${eur(x.plug_in_cost_eur)} charging on plug-in: saving ${eur(x.saving_eur)} (${x.saving_pct}%). Peak ${x.peak_kw} kW of ${x.grid_limit_kw} kW.` +
      (short.length ? ` Short: ${short.map((v) => `${v.name} ${v.short_kwh} kWh`).join(", ")}.` : " Every vehicle is fully charged by departure.");
  }

  function driverText(d) {
    if (!d) return "";
    const bits = [];
    if (d.wind_power && d.wind_power.change_pct != null) bits.push(`wind power ${Math.abs(d.wind_power.change_pct)}% ${d.wind_power.change_pct < 0 ? "below" : "above"}`);
    if (d.solar_radiation && d.solar_radiation.change_pct != null) bits.push(`sunshine ${Math.abs(d.solar_radiation.change_pct)}% ${d.solar_radiation.change_pct < 0 ? "below" : "above"}`);
    if (d.temperature && d.temperature.delta != null) bits.push(`${Math.abs(d.temperature.delta)}°C ${d.temperature.delta < 0 ? "colder" : "warmer"}`);
    if (!bits.length) return "";
    const up = (d.wind_power && d.wind_power.change_pct < -15) || (d.temperature && d.temperature.delta < -2);
    const down = (d.wind_power && d.wind_power.change_pct > 15);
    return ` Weather drivers vs the last ${d.lookback_days} days: ${bits.join(", ")}` +
      (up ? " — less wind and/or colder weather mean more expensive power plants set the price." : down ? " — more wind pushes cheaper renewable power into the market." : ".");
  }

  function fmtOutlook(o) {
    const vs = o.recent_avg_14d ? ` (${Math.abs(Math.round(100 * (o.average_p50 / o.recent_avg_14d - 1)))}% ${o.average_p50 < o.recent_avg_14d ? "below" : "above"} the last 14 days' ${o.recent_avg_14d})` : "";
    return `${o.market} ${o.market_day}: average ${o.average_p50} €/MWh${vs}. Cheapest ${o.cheapest_hours.map((x) => x.hour).join(", ")}; most expensive ${o.most_expensive_hours.map((x) => x.hour).join(", ")}. Typical P10–P90 range ±${Math.round(o.typical_uncertainty_p10_p90 / 2)} €/MWh.` +
      driverText(o.drivers);
  }

  async function offline(text) {
    const s = stateNow();
    const calls = A.parse(text, s.fleet);
    if (!calls.length) {
      return say("bot", "I can change the fleet and plan for you. Try: “Truck 2 leaves at 4”, “add two vans with 60 kWh arriving at 19”, “remove van 3”, “set the grid limit to 120 kW”, “protect against price spikes”, “switch to France” or “why are prices high tomorrow?”");
    }
    const parts = [], used = [];
    for (const c of calls) {
      const r = await runTool(c.name, c.args, s);
      used.push(c.name);
      if (c.name === "get_price_outlook") parts.push(fmtOutlook(r));
      else if (c.name !== "get_plan_summary" && r.message) parts.push(r.message);
    }
    if (calls.some((c) => !["get_price_outlook"].includes(c.name))) parts.push(fmtSummary(lastSummary));
    say("bot", parts.join(" "), used);
  }

  async function viaLlm(text) {
    chat.push({ role: "user", content: text });
    const used = [];
    for (let round = 0; round < 5; round++) {
      const r = await fetch("/api/assistant", { method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ messages: chat, state: { ...stateNow(), plan: lastSummary } }) });
      if (!r.ok) { const j = await r.json().catch(() => ({})); throw Object.assign(new Error(j.error || r.status), { fallback: true }); }
      const { message } = await r.json();
      chat.push(message);
      if (!message.tool_calls || !message.tool_calls.length) { say("bot", message.content || "Done.", used); return; }
      const s = stateNow();
      for (const c of message.tool_calls) {
        let args = {};
        try { args = JSON.parse(c.function.arguments || "{}"); } catch { /* keep empty */ }
        const result = await runTool(c.function.name, args, s);
        used.push(c.function.name);
        chat.push({ role: "tool", tool_call_id: c.id, content: JSON.stringify(result) });
      }
    }
    say("bot", fmtSummary(lastSummary), used);
  }

  async function ask(text) {
    text = text.trim(); if (!text || !site) return;
    say("user", text);
    $("ask").value = "";
    if (llm) {
      try { await viaLlm(text); return; } catch (e) {
        llm = false; chat = [];
        $("aiMode").textContent = "offline command mode (no LLM configured)";
      }
    }
    await offline(text);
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
    $("grid").addEventListener("input", plan);
    $("risk").addEventListener("change", plan);
    $("csv").addEventListener("click", downloadCsv);
    $("ocpp16").addEventListener("click", () => downloadOcpp("1.6"));
    $("ocpp201").addEventListener("click", () => downloadOcpp("2.0.1"));
    window.GPMarkets.bind($("market"), onMarket);
    $("askForm").addEventListener("submit", (e) => { e.preventDefault(); ask($("ask").value); });
    const examples = ["Truck 2 leaves at 4", "Add two vans with 60 kWh arriving at 19", "Set the grid limit to 120 kW", "Protect against price spikes", "Why are prices high tomorrow?"];
    $("chips").innerHTML = examples.map((x) => `<button type="button">${x}</button>`).join("");
    $("chips").addEventListener("click", (e) => { if (e.target.tagName === "BUTTON") ask(e.target.textContent); });
    $("aiMode").textContent = "AI assistant · edits the plan with tools, never invents numbers";
  }
  document.addEventListener("DOMContentLoaded", init);
})();
