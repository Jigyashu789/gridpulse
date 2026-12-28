/* GridPulse Solar + Battery Advisor: replay a year of hourly market prices for a depot with
   rooftop PV and a battery, against the same depot charging smartly without them.
   Pure functions, shared by solar.js and the node tests.

   Solar per hour = PVGIS mean yield for that month and UTC hour at the site's location and
   roof orientation (kWh per kWp) x the market's sunshine on that day relative to the month's
   average (from the same days as the prices), so sunny days line up with their low prices.

   Dispatch per day:
   - daytime: solar serves the site load, then charges the battery, the rest is exported;
   - fleet session (plug-in -> departure): solar in those hours first, then the battery in
     the most expensive hours, then the grid in the cheapest hours, within charger power.
   The battery is not charged from the grid (no arbitrage), so results are conservative. */
"use strict";
(function (root) {
  const DEFAULTS = {
    kwp: 100, batteryKwh: 100, batteryKw: null, roundTrip: 0.9,
    vehicles: 20, kwhPerVehicle: 40, chargerKw: 11, plugIn: 18, depart: 6, daysPerWeek: 5,
    siteKwhPerDay: 150, siteStart: 7, siteEnd: 18,
    feesPerKwh: 0.14, exportMode: "fixed", exportFixed: 0.055,
    pvCostPerKwp: 950, batteryCostPerKwh: 450, omPerKwpYear: 15,
    years: 20, discount: 0.05, degradation: 0.005,
  };

  /** Precompute local calendar fields and solar factors for a history once. */
  function prepare(hist) {
    const start = Date.parse(hist.start), n = hist.price.length, tz = hist.timezone || "Europe/Berlin";
    const fmt = new Intl.DateTimeFormat("en-GB", { timeZone: tz, hourCycle: "h23", year: "numeric",
      month: "2-digit", day: "2-digit", hour: "2-digit", weekday: "short" });
    const WD = { Mon: 0, Tue: 1, Wed: 2, Thu: 3, Fri: 4, Sat: 5, Sun: 6 };
    const hour = new Int8Array(n), weekday = new Int8Array(n), utcMonth = new Int8Array(n), utcHour = new Int8Array(n);
    const dayKey = new Array(n), utcDay = new Array(n);
    for (let i = 0; i < n; i++) {
      const d = new Date(start + i * 3600e3);
      const parts = Object.fromEntries(fmt.formatToParts(d).map((p) => [p.type, p.value]));
      hour[i] = +parts.hour; weekday[i] = WD[parts.weekday];
      dayKey[i] = `${parts.year}-${parts.month}-${parts.day}`;
      utcMonth[i] = d.getUTCMonth(); utcHour[i] = d.getUTCHours(); utcDay[i] = d.toISOString().slice(0, 10);
    }
    // daily sunshine factor: that day's radiation / mean daily radiation of its month
    const factor = new Float64Array(n).fill(1);
    if (Array.isArray(hist.solar) && hist.solar.length === n) {
      const dayRad = {}, dayMonth = {};
      for (let i = 0; i < n; i++) {
        const v = hist.solar[i];
        if (v == null) continue;
        dayRad[utcDay[i]] = (dayRad[utcDay[i]] || 0) + v; dayMonth[utcDay[i]] = utcMonth[i];
      }
      const monthSum = new Array(12).fill(0), monthDays = new Array(12).fill(0);
      for (const [d, r] of Object.entries(dayRad)) { monthSum[dayMonth[d]] += r; monthDays[dayMonth[d]]++; }
      for (let i = 0; i < n; i++) {
        const m = utcMonth[i], mean = monthDays[m] ? monthSum[m] / monthDays[m] : 0;
        const r = dayRad[utcDay[i]];
        if (mean > 0 && r != null) factor[i] = Math.min(3, r / mean);
      }
    }
    return { n, price: hist.price, hour, weekday, utcMonth, utcHour, dayKey, factor, tz };
  }

  function pvPerKwp(prep, pv, i) {
    return pv.profile_kwh_per_kwp[prep.utcMonth[i]][prep.utcHour[i]] * prep.factor[i];
  }

  function inSite(h, c) { return c.siteStart <= c.siteEnd ? h >= c.siteStart && h < c.siteEnd : h >= c.siteStart || h < c.siteEnd; }

  /** One year of operation. Returns energy flows and costs (EUR). */
  function simulate(prep, pv, cfg) {
    const c = { ...DEFAULTS, ...cfg };
    const batKw = c.batteryKw ?? c.batteryKwh / 2, sq = Math.sqrt(c.roundTrip);
    const siteHours = (() => { let k = 0; for (let h = 0; h < 24; h++) if (inSite(h, c)) k++; return k || 1; })();
    const sitePerHour = c.siteKwhPerDay / siteHours;
    const capKw = c.vehicles * c.chargerKw, need = c.vehicles * c.kwhPerVehicle;
    const cost = (p) => (p == null ? null : p / 1000 + c.feesPerKwh);
    const exportValue = (p) => (c.exportMode === "market" ? Math.max(0, (p ?? 0) / 1000) : c.exportFixed);

    let soc = 0;
    const r = { baseline: 0, withSystem: 0, exportRevenue: 0, pvKwh: 0, pvUsed: 0, exported: 0,
      fleetKwh: 0, fleetFromSolar: 0, fleetFromBattery: 0, gridKwh: 0, unmet: 0, sessions: 0,
      monthlySaving: new Array(12).fill(0) };
    const book = (i, base, withSys) => {
      r.baseline += base; r.withSystem += withSys; r.monthlySaving[prep.utcMonth[i]] += base - withSys;
    };

    let i = 0;
    while (i < prep.n) {
      const h = prep.hour[i];
      if (h === c.plugIn) {
        // collect the session window
        const win = [];
        let j = i;
        do { win.push(j); j++; } while (j < prep.n && prep.hour[j] !== c.depart && win.length < 30);
        const operating = prep.weekday[i] < c.daysPerWeek;
        const E = operating ? need : 0;
        settleSession(win, E);
        i = j;
        continue;
      }
      // daytime hour
      const p = prep.price[i], gc = cost(p);
      if (gc == null) { i++; continue; }
      const site = inSite(h, c) ? sitePerHour : 0;
      const pvk = pvPerKwp(prep, pv, i) * c.kwp;
      r.pvKwh += pvk;
      const direct = Math.min(pvk, site);
      let surplus = pvk - direct;
      const charge = Math.min(surplus, batKw, Math.max(0, (c.batteryKwh - soc) / sq));
      soc += charge * sq; surplus -= charge;
      r.pvUsed += direct + charge; r.exported += surplus;
      const ex = surplus * exportValue(p);
      r.exportRevenue += ex; r.gridKwh += site - direct;
      book(i, site * gc, (site - direct) * gc - ex);
      i++;
    }

    function settleSession(win, E) {
      const hrs = win.filter((k) => prep.price[k] != null);
      const used = {}, base = {}, grid = {};
      hrs.forEach((k) => { used[k] = 0; base[k] = 0; grid[k] = 0; });
      // site load inside the window (from grid in both cases unless solar covers it)
      let remaining = E;
      // baseline: fleet in the cheapest hours within charger power
      let rb = E;
      for (const k of [...hrs].sort((a, b) => prep.price[a] - prep.price[b])) {
        const e = Math.min(capKw, rb); base[k] += e; rb -= e; if (rb <= 1e-9) break;
      }
      // with system: solar in the window first
      for (const k of hrs) {
        const pvk = pvPerKwp(prep, pv, k) * c.kwp; r.pvKwh += pvk;
        const site = inSite(prep.hour[k], c) ? sitePerHour : 0;
        const toSite = Math.min(pvk, site);
        const toFleet = Math.min(pvk - toSite, capKw, remaining);
        used[k] += toFleet; remaining -= toFleet; r.fleetFromSolar += toFleet;
        let surplus = pvk - toSite - toFleet;
        const ch = Math.min(surplus, batKw, Math.max(0, (c.batteryKwh - soc) / sq));
        soc += ch * sq; surplus -= ch;
        r.pvUsed += toSite + toFleet + ch; r.exported += surplus;
        const ex = surplus * exportValue(prep.price[k]); r.exportRevenue += ex;
        const gc = cost(prep.price[k]);
        book(k, site * gc, (site - toSite) * gc - ex);
        r.gridKwh += site - toSite;
      }
      // battery into the most expensive hours
      for (const k of [...hrs].sort((a, b) => prep.price[b] - prep.price[a])) {
        if (remaining <= 1e-9 || soc <= 1e-9) break;
        const e = Math.min(batKw, capKw - used[k], soc * sq, remaining);
        if (e <= 0) continue;
        used[k] += e; soc -= e / sq; remaining -= e; r.fleetFromBattery += e;
      }
      // grid into the cheapest hours
      for (const k of [...hrs].sort((a, b) => prep.price[a] - prep.price[b])) {
        if (remaining <= 1e-9) break;
        const e = Math.min(capKw - used[k], remaining);
        if (e <= 0) continue;
        used[k] += e; grid[k] += e; remaining -= e;
      }
      r.unmet += Math.max(0, remaining);
      for (const k of hrs) {
        const gc = cost(prep.price[k]);
        book(k, base[k] * gc, grid[k] * gc);
        r.gridKwh += grid[k];
      }
      if (E > 0) { r.sessions++; r.fleetKwh += E; }
    }

    const days = prep.n / 24, scale = 365 / days;
    for (const k of ["baseline", "withSystem", "exportRevenue", "pvKwh", "pvUsed", "exported",
      "fleetKwh", "fleetFromSolar", "fleetFromBattery", "gridKwh", "unmet"]) r[k] *= scale;
    r.monthlySaving = r.monthlySaving.map((v) => v * scale);
    r.selfConsumption = r.pvKwh > 0 ? r.pvUsed / r.pvKwh : 0;
    return r;
  }

  /** Investment view of one configuration. */
  function economics(sim, cfg) {
    const c = { ...DEFAULTS, ...cfg };
    const capex = c.kwp * c.pvCostPerKwp + c.batteryKwh * c.batteryCostPerKwh;
    const om = c.kwp * c.omPerKwpYear;
    const saving = sim.baseline - sim.withSystem - om; // withSystem already nets export revenue
    let npv = -capex;
    for (let y = 1; y <= c.years; y++) npv += (saving * Math.pow(1 - c.degradation, y - 1)) / Math.pow(1 + c.discount, y);
    return { capex, om, annualSaving: saving, payback: saving > 0 ? capex / saving : null, npv };
  }

  /** Try PV and battery sizes; return every option and the best by NPV. */
  function sweep(prep, pv, cfg, roofMaxKwp) {
    const c = { ...DEFAULTS, ...cfg };
    const nightKwh = c.vehicles * c.kwhPerVehicle;
    const kwps = [...new Set([0, 0.25, 0.5, 0.75, 1].map((f) => Math.round(f * roofMaxKwp)))];
    const bats = [...new Set([0, 0.25, 0.5, 1].map((f) => Math.round((f * nightKwh) / 10) * 10))];
    const options = [];
    for (const kwp of kwps) for (const batteryKwh of bats) {
      if (kwp === 0 && batteryKwh === 0) continue;
      const cc = { ...cfg, kwp, batteryKwh, batteryKw: null };
      const sim = simulate(prep, pv, cc);
      options.push({ kwp, batteryKwh, ...economics(sim, cc), selfConsumption: sim.selfConsumption });
    }
    const best = options.reduce((a, b) => (b.npv > a.npv ? b : a), options[0]);
    return { options, best };
  }

  /** Fallback when PVGIS is unavailable: the market's own hourly sunshine shape, scaled to
   *  a latitude-based annual yield (rough: ~1450 kWh/kWp at 42°N to ~950 at 56°N). */
  function profileFromMarket(hist, lat) {
    const start = Date.parse(hist.start);
    const sum = Array.from({ length: 12 }, () => new Array(24).fill(0));
    const cnt = Array.from({ length: 12 }, () => new Array(24).fill(0));
    (hist.solar || []).forEach((v, i) => {
      if (v == null) return;
      const d = new Date(start + i * 3600e3);
      sum[d.getUTCMonth()][d.getUTCHours()] += v; cnt[d.getUTCMonth()][d.getUTCHours()]++;
    });
    const mdays = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
    const raw = sum.map((r, m) => r.map((v, h) => (cnt[m][h] ? v / cnt[m][h] : 0)));
    const total = raw.reduce((a, r, m) => a + r.reduce((x, y) => x + y, 0) * mdays[m], 0);
    const annual = Math.max(800, Math.min(1600, 1450 - 35.7 * (lat - 42)));
    return { source: "approximate (market sunshine, PVGIS unavailable)", approximate: true,
      annual_kwh_per_kwp: Math.round(annual),
      profile_kwh_per_kwp: raw.map((r) => r.map((v) => (total ? (v * annual) / total : 0))) };
  }

  const api = { DEFAULTS, prepare, simulate, economics, sweep, profileFromMarket };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.GPSolar = api;
})(typeof window !== "undefined" ? window : globalThis);
