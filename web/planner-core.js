/* GridPulse fleet planner core: cost-optimal charging of many vehicles under a shared depot
 * grid-connection limit, solved exactly as a min-cost flow.
 *
 *   source --(kWh needed)--> vehicle --(charger kW, only while plugged in)--> hour
 *          hour --(grid limit kW, cost = price)--> sink
 *
 * Successive shortest paths (Bellman-Ford/SPFA, so negative prices are fine) give the
 * cheapest feasible allocation; whatever cannot be delivered is reported as unmet energy.
 * Works in the browser (window.PlannerCore) and in Node (module.exports). */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.PlannerCore = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";
  const EPS = 1e-9;

  class MinCostFlow {
    constructor(n) { this.n = n; this.g = Array.from({ length: n }, () => []); }
    addEdge(u, v, cap, cost) {
      const a = { to: v, cap, cost, flow: 0, rev: null };
      const b = { to: u, cap: 0, cost: -cost, flow: 0, rev: a };
      a.rev = b; this.g[u].push(a); this.g[v].push(b);
      return a;
    }
    run(s, t) {
      let flow = 0, cost = 0;
      for (;;) {
        const dist = new Array(this.n).fill(Infinity), inQ = new Array(this.n).fill(false);
        const prevE = new Array(this.n).fill(null);
        dist[s] = 0; const q = [s]; inQ[s] = true;
        while (q.length) {
          const u = q.shift(); inQ[u] = false;
          for (const e of this.g[u]) {
            if (e.cap - e.flow > EPS && dist[u] + e.cost < dist[e.to] - 1e-12) {
              dist[e.to] = dist[u] + e.cost; prevE[e.to] = e;
              if (!inQ[e.to]) { inQ[e.to] = true; q.push(e.to); }
            }
          }
        }
        if (dist[t] === Infinity) break;
        let push = Infinity;
        for (let v = t; v !== s; v = prevE[v].rev.to) push = Math.min(push, prevE[v].cap - prevE[v].flow);
        if (push <= EPS) break;
        for (let v = t; v !== s; v = prevE[v].rev.to) { prevE[v].flow += push; prevE[v].rev.flow -= push; }
        flow += push; cost += push * dist[t];
      }
      return { flow, cost };
    }
  }

  /** Hours (indices into `hours`) a vehicle is plugged in: from arrival up to, not including,
   * departure. `hours[i].day` is 0 for today, 1 for tomorrow; `.hour` is the local hour. */
  function availability(vehicle, hours) {
    const arrDay = vehicle.arrive >= 12 ? 0 : 1;
    const depDay = arrDay === 0 && vehicle.depart <= vehicle.arrive ? 1 : arrDay;
    const a = arrDay * 24 + vehicle.arrive, d = depDay * 24 + vehicle.depart;
    const out = [];
    hours.forEach((h, i) => { const k = h.day * 24 + h.hour; if (k >= a && k < d) out.push(i); });
    return out;
  }

  /** Optimal plan. vehicles: [{name, arrive, depart, kwh, kw}], hours: [{day, hour, price}]
   * (price in EUR/MWh), gridKw: depot limit. Returns per-vehicle kW per hour and totals. */
  function optimise(vehicles, hours, gridKw) {
    const V = vehicles.length, H = hours.length, S = 0, T = V + H + 1;
    const mcf = new MinCostFlow(V + H + 2);
    const links = vehicles.map(() => new Map());
    vehicles.forEach((v, i) => {
      mcf.addEdge(S, 1 + i, Math.max(0, v.kwh), 0);
      for (const h of availability(v, hours)) links[i].set(h, mcf.addEdge(1 + i, 1 + V + h, v.kw, 0));
    });
    // Cost in EUR per kWh; a tiny time tie-break makes equal-price plans charge earlier.
    hours.forEach((h, j) => mcf.addEdge(1 + V + j, T, gridKw, h.price / 1000 + j * 1e-9));
    mcf.run(S, T);
    const alloc = vehicles.map((_, i) => hours.map((_, j) => (links[i].has(j) ? links[i].get(j).flow : 0)));
    return summarise(vehicles, hours, alloc, gridKw);
  }

  /** Business as usual: every vehicle charges at full power from plug-in, first come first
   * served when the grid limit binds (simple load management). */
  function plugIn(vehicles, hours, gridKw) {
    const remaining = vehicles.map((v) => Math.max(0, v.kwh));
    const avail = vehicles.map((v) => new Set(availability(v, hours)));
    const order = vehicles.map((v, i) => i).sort((a, b) => {
      const ka = (vehicles[a].arrive >= 12 ? 0 : 24) + vehicles[a].arrive;
      const kb = (vehicles[b].arrive >= 12 ? 0 : 24) + vehicles[b].arrive;
      return ka - kb || a - b;
    });
    const alloc = vehicles.map(() => new Array(hours.length).fill(0));
    hours.forEach((_, j) => {
      let cap = gridKw;
      for (const i of order) {
        if (cap <= EPS || remaining[i] <= EPS || !avail[i].has(j)) continue;
        const kw = Math.min(vehicles[i].kw, remaining[i], cap);
        alloc[i][j] = kw; remaining[i] -= kw; cap -= kw;
      }
    });
    return summarise(vehicles, hours, alloc, gridKw);
  }

  function summarise(vehicles, hours, alloc, gridKw) {
    const load = hours.map((_, j) => alloc.reduce((t, row) => t + row[j], 0));
    const per = vehicles.map((v, i) => {
      const row = alloc[i];
      const kwh = row.reduce((a, b) => a + b, 0);
      const cost = row.reduce((t, kw, j) => t + (kw * hours[j].price) / 1000, 0);
      const used = row.map((kw, j) => (kw > 1e-6 ? j : -1)).filter((j) => j >= 0);
      return { name: v.name, kwh, cost, unmet: Math.max(0, v.kwh - kwh),
        avgPrice: kwh > 0 ? (cost / kwh) * 1000 : null,
        first: used.length ? used[0] : null, last: used.length ? used[used.length - 1] : null, row };
    });
    return {
      alloc, load, per,
      cost: per.reduce((t, p) => t + p.cost, 0),
      kwh: per.reduce((t, p) => t + p.kwh, 0),
      unmet: per.reduce((t, p) => t + p.unmet, 0),
      peakKw: Math.max(0, ...load),
      gridKw,
    };
  }

  /** CSV of the plan: one row per vehicle and charging hour. */
  function toCsv(plan, hours, label) {
    const lines = ["vehicle,start_local,end_local,power_kw,price_eur_mwh,cost_eur,price_source"];
    plan.per.forEach((p) => p.row.forEach((kw, j) => {
      if (kw <= 1e-6) return;
      const h = hours[j];
      const name = /[",\n]/.test(p.name) ? `"${p.name.replace(/"/g, '""')}"` : p.name;
      lines.push([name, label(j, 0), label(j, 1), kw.toFixed(2), h.price.toFixed(2),
        ((kw * h.price) / 1000).toFixed(2), h.known ? "day-ahead (published)" : "forecast P50"].join(","));
    }));
    return lines.join("\n") + "\n";
  }

  return { MinCostFlow, availability, optimise, plugIn, toCsv };
});
