/* Savings calculator core: replays a depot over real nights, charge-on-plug-in vs cheapest hours
 * before departure. Works in the browser (window.RoiCore) and in Node. */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.RoiCore = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  /** Cost in EUR of one night: `need` kWh per vehicle at up to `kw`, filling hours in `order`. */
  function nightCost(prices, order, { vans, kwh, kw }) {
    let rem = kwh, cost = 0;
    for (const i of order) {
      if (rem <= 1e-9) break;
      const k = Math.min(kw, rem);
      cost += (k / 1000) * prices[i]; rem -= k;
    }
    return cost * vans;
  }

  /** points: [{day: "YYYY-MM-DD", hour, price}] in local market time, oldest first.
   * Nights with missing hours (gaps, clock changes) are skipped. */
  function replay(points, fleet) {
    const { hin, hout } = fleet, len = 24 - hin + hout;
    const byDay = new Map();
    for (const p of points) { if (!byDay.has(p.day)) byDay.set(p.day, []); byDay.get(p.day).push(p); }
    const days = [...byDay.keys()].sort(), nights = [];
    for (let k = 0; k < days.length - 1; k++) {
      const next = new Date(Date.parse(days[k] + "T00:00:00Z") + 864e5).toISOString().slice(0, 10);
      if (days[k + 1] !== next) continue;
      const win = byDay.get(days[k]).filter((p) => p.hour >= hin).concat(byDay.get(next).filter((p) => p.hour < hout));
      if (win.length !== len || win.some((p) => p.price == null)) continue;
      const prices = win.map((p) => p.price), idx = prices.map((_, i) => i);
      nights.push({ day: days[k], dumb: nightCost(prices, idx, fleet),
        smart: nightCost(prices, [...idx].sort((a, b) => prices[a] - prices[b]), fleet) });
    }
    return nights;
  }

  /** Average per night, saving per year, and monthly averages for the chart. */
  function summary(nights) {
    const avg = (a, f) => a.reduce((t, n) => t + f(n), 0) / a.length;
    const dumb = avg(nights, (n) => n.dumb), smart = avg(nights, (n) => n.smart);
    const groups = new Map();
    for (const n of nights) { const m = n.day.slice(0, 7); if (!groups.has(m)) groups.set(m, []); groups.get(m).push(n); }
    const months = [...groups].map(([month, a]) => ({ month, dumb: avg(a, (n) => n.dumb), smart: avg(a, (n) => n.smart) }));
    return { nights: nights.length, dumb, smart, yearly: (dumb - smart) * 365, pct: dumb > 0 ? (100 * (dumb - smart)) / dumb : 0, months };
  }

  return { nightCost, replay, summary };
});
