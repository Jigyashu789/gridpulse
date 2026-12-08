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
  function optimise(vehicles, hours, gridKw, tiers = null) {
    const V = vehicles.length, H = hours.length, S = 0, T = V + H + 1;
    const mcf = new MinCostFlow(V + H + 2);
    const links = vehicles.map(() => new Map());
    vehicles.forEach((v, i) => {
      mcf.addEdge(S, 1 + i, Math.max(0, v.kwh), 0);
      for (const h of availability(v, hours)) links[i].set(h, mcf.addEdge(1 + i, 1 + V + h, v.kw, 0));
    });
    // Cost in EUR per kWh; a tiny time tie-break makes equal-price plans charge earlier.
    // Optional tiers [{cap kW, adder EUR/MWh}] model grid tariffs, e.g. a booked capacity at
    // the normal energy rate plus a surcharged band above it (tiers must have rising adders).
    const bands = tiers || [{ cap: gridKw, adder: 0 }];
    hours.forEach((h, j) => bands.forEach((b) => {
      if (b.cap > EPS) mcf.addEdge(1 + V + j, T, b.cap, (h.price + b.adder) / 1000 + j * 1e-9);
    }));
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

  /** OCPP charging profiles: one absolute TxProfile per vehicle, limits in W per period.
   * `hours[j].time` must be an ISO timestamp (UTC). version "1.6" gives SetChargingProfile
   * request payloads, "2.0.1" gives SetChargingProfileRequest payloads. Connector/EVSE ids
   * and transaction ids are placeholders the CPMS fills in. */
  function toOcpp(plan, hours, version = "1.6", profileIdBase = 1000) {
    const t0 = (j) => new Date(hours[j].time).getTime();
    return plan.per.map((p, i) => {
      const used = p.row.map((kw, j) => [kw, j]).filter(([kw]) => kw > 1e-6);
      if (!used.length) return null;
      const first = used[0][1], last = used[used.length - 1][1];
      const start = t0(first);
      const periods = [];
      for (let j = first; j <= last + 1 && j <= hours.length; j++) {
        const kw = j <= last ? p.row[j] : 0;
        const limit = Math.round(kw * 1000);
        const startPeriod = Math.round(((j < hours.length ? t0(j) : t0(j - 1) + 3600e3) - start) / 1000);
        if (!periods.length || periods[periods.length - 1].limit !== limit) periods.push({ startPeriod, limit });
      }
      const schedule = {
        startSchedule: new Date(start).toISOString(),
        duration: periods[periods.length - 1].startPeriod,
        chargingRateUnit: "W",
        chargingSchedulePeriod: periods.map((x) => (version === "1.6" ? x : { ...x, numberPhases: 3 })),
      };
      const profile = { stackLevel: 1, chargingProfilePurpose: "TxProfile", chargingProfileKind: "Absolute" };
      if (version === "1.6") {
        return { vehicle: p.name, action: "SetChargingProfile",
          payload: { connectorId: 1, csChargingProfiles: { chargingProfileId: profileIdBase + i, transactionId: 0, ...profile, chargingSchedule: schedule } } };
      }
      return { vehicle: p.name, action: "SetChargingProfile",
        payload: { evseId: 1, chargingProfile: { id: profileIdBase + i, transactionId: "", ...profile, chargingSchedule: [{ id: 1, ...schedule }] } } };
    }).filter(Boolean);
  }

  /* ---------------------------------------------------------------- risk
   * Scenarios: known (published) hours are fixed; forecast hours follow whole-day error
   * paths from the backtest, z = (actual - p50) / (p90 - p10), so hours move together. */
  function scenarioPrices(hours, paths) {
    const fc = hours.map((h, j) => (h.known ? -1 : j)).filter((j) => j >= 0);
    return paths.map((z) => hours.map((h, j) => {
      if (h.known) return h.p50;
      const k = fc.indexOf(j);
      const band = Math.max(1, (h.p90 ?? h.p50) - (h.p10 ?? h.p50));
      return h.p50 + (z[Math.min(k, z.length - 1)] ?? 0) * band;
    }));
  }

  function quantile(sorted, q) {
    if (!sorted.length) return NaN;
    const pos = (sorted.length - 1) * q, lo = Math.floor(pos), hi = Math.ceil(pos);
    return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
  }

  /** Cost distribution of a plan across price scenarios (EUR). */
  function costStats(plan, scen, alpha = 0.9) {
    const costs = scen.map((prices) => plan.load.reduce((t, kw, j) => t + (kw * prices[j]) / 1000, 0));
    const s = [...costs].sort((a, b) => a - b);
    const k = Math.max(1, Math.ceil(s.length * (1 - alpha)));
    const tail = s.slice(-k);
    return { mean: s.reduce((a, b) => a + b, 0) / s.length, p10: quantile(s, 0.1), p50: quantile(s, 0.5),
      p90: quantile(s, 0.9), cvar: tail.reduce((a, b) => a + b, 0) / tail.length, costs };
  }

  /** Candidate plans optimised on risk-adjusted prices p50 + lambda * (p90 - p50) for the
   * forecast hours (published hours unchanged), each evaluated on the scenarios. Raising
   * lambda pushes energy into hours whose price is already known or less uncertain. */
  function riskFrontier(vehicles, hours, gridKw, paths, lambdas = [0, 0.25, 0.5, 0.75, 1, 1.5]) {
    const scen = scenarioPrices(hours, paths);
    return lambdas.map((lambda) => {
      const adj = hours.map((h) => ({ ...h, price: h.known ? h.p50 : h.p50 + lambda * ((h.p90 ?? h.p50) - h.p50) }));
      const plan = optimise(vehicles, adj, gridKw);
      return { lambda, plan, ...costStats(plan, scen) };
    });
  }

  /** "expected" → lowest mean, "protect" → lowest CVaR, "balanced" → lowest mean + CVaR. */
  function pickPlan(frontier, preference = "expected") {
    const score = { expected: (c) => c.mean, protect: (c) => c.cvar, balanced: (c) => c.mean + c.cvar }[preference] || ((c) => c.mean);
    return frontier.reduce((best, c) => (score(c) < score(best) - 1e-9 ? c : best), frontier[0]);
  }

  return { MinCostFlow, availability, optimise, plugIn, toCsv, toOcpp,
    scenarioPrices, costStats, riskFrontier, pickPlan, quantile };
});
