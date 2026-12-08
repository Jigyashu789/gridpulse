/* GridPulse capacity advisor core: replay a fleet over many real nights and price the grid
 * connection under two tariff models.
 *
 *  - Today (Germany, metered business customers): demand charge on the year's peak kW
 *    (Leistungspreis, EUR/kW/yr) plus a grid energy rate (ct/kWh). Smart charging lets the
 *    depot choose a lower peak limit L.
 *  - Capacity model proposed in the BNetzA "AgNes" draft (from 2029): the customer books a
 *    capacity C (EUR/kW/yr); energy drawn within C pays the normal grid energy rate, energy
 *    above C pays a surcharged rate (draft: 200-350% of the normal rate).
 *
 * For each candidate L or C the fleet is re-optimised every night (min-cost flow with
 * tiered grid prices), so the comparison includes how charging adapts to the tariff.
 * Works in the browser (window.CapacityCore) and in Node. */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory(require("./planner-core.js"));
  else root.CapacityCore = factory(root.PlannerCore);
})(typeof self !== "undefined" ? self : this, function (P) {
  "use strict";

  /** Split an hourly price history into planning nights: local day k 12:00 to day k+1 12:00.
   * `localOf(isoOrMs)` returns {date, hour, dow} in market time (injected for testability). */
  function buildNights(history, localOf, { maxNights = 365, weekdaysOnly = false } = {}) {
    const start = new Date(history.start).getTime(), step = (history.step_minutes || 60) * 60e3;
    const pts = history.price.map((price, i) => ({ ms: start + i * step, price, ...localOf(start + i * step) }));
    const nights = [];
    for (let i = 0; i < pts.length; i++) {
      if (pts[i].hour !== 12) continue;
      const win = pts.slice(i, i + 24);
      if (win.length < 24 || win.some((p) => p.price == null)) continue;
      if (weekdaysOnly && (pts[i].dow === 5 || pts[i].dow === 6)) continue; // Fri, Sat nights
      nights.push({ date: pts[i].date, hours: win.map((p) => ({ day: p.date === pts[i].date ? 0 : 1, hour: p.hour, price: p.price })) });
    }
    return nights.slice(-maxNights);
  }

  const sum = (a) => a.reduce((x, y) => x + y, 0);

  /** Plug-in charging (no smart control) under the physical connection limit. */
  function unmanaged(fleet, nights, connectionKw) {
    let peak = 0, kwh = 0, wholesale = 0, unmet = 0;
    for (const n of nights) {
      const p = P.plugIn(fleet, n.hours, connectionKw);
      peak = Math.max(peak, p.peakKw); kwh += p.kwh; unmet += p.unmet;
      wholesale += sum(p.load.map((kw, j) => (kw * n.hours[j].price) / 1000));
      n._plugLoad = p.load;
    }
    return { peak, kwh, wholesale, unmet };
  }

  /** One candidate under the demand-charge model: smart charging capped at limitKw. */
  function demandCase(fleet, nights, limitKw, t) {
    let peak = 0, kwh = 0, wholesale = 0, unmet = 0;
    for (const n of nights) {
      const p = P.optimise(fleet, n.hours, limitKw, [{ cap: limitKw, adder: t.energyCt * 10 }]);
      peak = Math.max(peak, p.peakKw); kwh += p.kwh; unmet += p.unmet;
      wholesale += sum(p.load.map((kw, j) => (kw * n.hours[j].price) / 1000));
    }
    return { limit: limitKw, peak, kwh, wholesale, unmet };
  }

  /** One candidate under the capacity model: booked capacity C, surcharge above it. */
  function capacityCase(fleet, nights, bookedKw, connectionKw, t) {
    const ap1 = t.ap1Ct * 10, ap2 = t.ap1Ct * 10 * t.overrunFactor;
    let peak = 0, kwh = 0, wholesale = 0, unmet = 0, over = 0, overHours = 0;
    for (const n of nights) {
      const tiers = [{ cap: Math.min(bookedKw, connectionKw), adder: ap1 }, { cap: Math.max(0, connectionKw - bookedKw), adder: ap2 }];
      const p = P.optimise(fleet, n.hours, connectionKw, tiers);
      peak = Math.max(peak, p.peakKw); kwh += p.kwh; unmet += p.unmet;
      wholesale += sum(p.load.map((kw, j) => (kw * n.hours[j].price) / 1000));
      for (const kw of p.load) if (kw > bookedKw + 1e-6) { over += kw - bookedKw; overHours++; }
    }
    return { booked: bookedKw, peak, kwh, wholesale, unmet, overKwh: over, overHours };
  }

  /** Annualised costs in EUR/yr. Night totals are scaled to a year by nightsPerYear / n. */
  function annualDemand(c, n, nightsPerYear, t) {
    const f = nightsPerYear / n;
    const energy = (c.wholesale + (c.kwh * t.energyCt) / 100) * f;
    return { ...c, energyEur: energy, fixedEur: c.peak * t.demandEurPerKw, totalEur: energy + c.peak * t.demandEurPerKw, feasible: c.unmet < 0.5 };
  }
  function annualCapacity(c, n, nightsPerYear, t) {
    const f = nightsPerYear / n;
    const grid = ((c.kwh - c.overKwh) * t.ap1Ct + c.overKwh * t.ap1Ct * t.overrunFactor) / 100;
    const energy = (c.wholesale + grid) * f;
    return { ...c, energyEur: energy, fixedEur: c.booked * t.capacityEurPerKw, totalEur: energy + c.booked * t.capacityEurPerKw,
      overrunEur: ((c.overKwh * t.ap1Ct * (t.overrunFactor - 1)) / 100) * f, feasible: c.unmet < 0.5 };
  }

  /** Candidate kW values between the average power the fleet needs and the connection. */
  function candidates(fleet, connectionKw, unmanagedPeak, steps = 16) {
    const lo = Math.max(1, Math.floor(0.25 * Math.min(connectionKw, unmanagedPeak)));
    const hi = Math.max(lo + 1, Math.ceil(Math.min(connectionKw, unmanagedPeak)));
    const out = new Set();
    for (let i = 0; i <= steps; i++) out.add(Math.round(lo + ((hi - lo) * i) / steps));
    return [...out].sort((a, b) => a - b);
  }

  return { buildNights, unmanaged, demandCase, capacityCase, annualDemand, annualCapacity, candidates };
});
