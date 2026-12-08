// Run with: node --test tests/js
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
const P = createRequire(import.meta.url)("../../web/planner-core.js");

// 24 hours: today 12..23 then tomorrow 00..11
const mkHours = (prices) => prices.map((price, i) => ({ day: i < 12 ? 0 : 1, hour: (12 + i) % 24, price }));
const flat = (v) => new Array(24).fill(v);

test("availability crosses midnight", () => {
  const h = mkHours(flat(100));
  const a = P.availability({ arrive: 18, depart: 6 }, h);
  assert.equal(a.length, 12);
  assert.equal(h[a[0]].hour, 18);
  assert.equal(h[a.at(-1)].hour, 5);
});

test("single vehicle picks the cheapest available hours", () => {
  const prices = flat(200); prices[14] = 10; prices[15] = 20; prices[2] = 5; // 02:00 is before arrival
  const plan = P.optimise([{ name: "v", arrive: 18, depart: 6, kwh: 20, kw: 11 }], mkHours(prices), 1000);
  assert.ok(Math.abs(plan.kwh - 20) < 1e-6);
  assert.ok(Math.abs(plan.alloc[0][14] - 11) < 1e-6 && Math.abs(plan.alloc[0][15] - 9) < 1e-6);
  assert.equal(plan.alloc[0][2], 0);
});

test("grid and charger limits hold and beat plug-in charging", () => {
  const prices = [300, 280, 250, 240, 230, 200, 150, 120, 80, 60, 50, 55, 40, 30, 35, 45, 70, 90, 110, 160, 220, 260, 290, 310];
  const hours = mkHours(prices);
  const fleet = [
    { name: "a", arrive: 17, depart: 7, kwh: 40, kw: 11 },
    { name: "b", arrive: 19, depart: 5, kwh: 30, kw: 11 },
    { name: "c", arrive: 22, depart: 4, kwh: 20, kw: 22 },
  ];
  const plan = P.optimise(fleet, hours, 25);
  plan.load.forEach((kw) => assert.ok(kw <= 25 + 1e-6));
  assert.ok(plan.unmet < 1e-6);
  const base = P.plugIn(fleet, hours, 25);
  assert.ok(plan.cost < base.cost);
  plan.per.forEach((p, i) => p.row.forEach((kw) => assert.ok(kw <= fleet[i].kw + 1e-6)));
});

test("infeasible demand is reported as unmet energy", () => {
  const plan = P.optimise([{ name: "x", arrive: 22, depart: 1, kwh: 100, kw: 11 }], mkHours(flat(100)), 500);
  assert.ok(Math.abs(plan.kwh - 33) < 1e-6);
  assert.ok(Math.abs(plan.unmet - 67) < 1e-6);
});

test("negative prices are used first", () => {
  const prices = flat(50); prices[13] = -20;
  const plan = P.optimise([{ name: "v", arrive: 12, depart: 11, kwh: 5, kw: 11 }], mkHours(prices), 50);
  assert.ok(Math.abs(plan.alloc[0][13] - 5) < 1e-6);
  assert.ok(plan.cost < 0);
});

test("competing vehicles share the cheap hour optimally", () => {
  // two vehicles competing for one cheap hour under a 10 kW limit
  const prices = flat(100); prices[6] = 0;
  const fleet = [{ name: "a", arrive: 12, depart: 11, kwh: 10, kw: 10 }, { name: "b", arrive: 12, depart: 11, kwh: 10, kw: 10 }];
  const plan = P.optimise(fleet, mkHours(prices), 10);
  assert.ok(Math.abs(plan.cost - 1.0) < 1e-6); // 10 kWh at 0 + 10 kWh at 100 EUR/MWh = 1 EUR
});

test("csv export", () => {
  const hours = mkHours(flat(100));
  const plan = P.optimise([{ name: 'Van "1"', arrive: 20, depart: 6, kwh: 11, kw: 11 }], hours, 50);
  const csv = P.toCsv(plan, hours, (j, end) => `${hours[j].hour + end}:00`);
  assert.match(csv, /^vehicle,start_local/);
  assert.match(csv, /"Van ""1""",20:00,21:00,11.00,100.00,1.10/);
});

test("ocpp 1.6 profile: periods follow the plan and end at zero", () => {
  const prices = flat(200); prices[10] = 10; prices[11] = 20; prices[13] = 15;
  const hours = mkHours(prices).map((h, j) => ({ ...h, time: new Date(Date.UTC(2026, 11, 8, 11 + j)).toISOString() }));
  const plan = P.optimise([{ name: "v", arrive: 12, depart: 11, kwh: 25, kw: 11 }], hours, 100);
  const [msg] = P.toOcpp(plan, hours, "1.6");
  const cp = msg.payload.csChargingProfiles;
  assert.equal(cp.chargingProfileKind, "Absolute");
  assert.equal(cp.chargingSchedule.startSchedule, hours[10].time);
  assert.deepEqual(cp.chargingSchedule.chargingSchedulePeriod, [
    { startPeriod: 0, limit: 11000 }, { startPeriod: 3600, limit: 3000 },
    { startPeriod: 7200, limit: 0 }, { startPeriod: 10800, limit: 11000 }, { startPeriod: 14400, limit: 0 }]);
  assert.equal(cp.chargingSchedule.duration, 14400);
  const [m2] = P.toOcpp(plan, hours, "2.0.1");
  assert.equal(m2.payload.chargingProfile.chargingSchedule[0].chargingSchedulePeriod[0].numberPhases, 3);
});

test("scenarios keep published hours fixed and move forecast hours by the band", () => {
  const hours = [{ known: true, p50: 100, price: 100 }, { known: false, p50: 50, p10: 40, p90: 80, price: 50 }];
  const sc = P.scenarioPrices(hours, [[0.5], [-0.25]]);
  assert.deepEqual(sc, [[100, 70], [100, 40]]);
});

test("protect preference shifts energy to known hours when the forecast is uncertain", () => {
  // 4 known hours at 100, then 8 forecast hours at p50 90 but very uncertain (p90 300)
  const hours = [];
  for (let j = 0; j < 12; j++) {
    const known = j < 4;
    hours.push({ day: j < 6 ? 0 : 1, hour: (18 + j) % 24, known, p50: known ? 100 : 90, p10: known ? 100 : 60,
      p90: known ? 100 : 300, price: known ? 100 : 90 });
  }
  // zero-mean errors with a heavy upper tail: cheap on average, occasionally a spike
  const paths = [...Array(6).fill(new Array(8).fill(-0.15)), new Array(8).fill(0.9)];
  const fleet = [{ name: "v", arrive: 18, depart: 6, kwh: 22, kw: 11 }];
  const fr = P.riskFrontier(fleet, hours, 50, paths);
  const exp = P.pickPlan(fr, "expected"), safe = P.pickPlan(fr, "protect");
  assert.ok(safe.cvar <= exp.cvar + 1e-9);
  assert.ok(exp.mean <= safe.mean + 1e-9);
  const knownKwh = (c) => c.plan.load.slice(0, 4).reduce((a, b) => a + b, 0);
  assert.ok(knownKwh(safe) > knownKwh(exp));
});

test("cost stats: quantiles and cvar", () => {
  const plan = { load: [1000] };
  const st = P.costStats(plan, [[10], [20], [30], [40], [50], [60], [70], [80], [90], [100]], 0.8);
  assert.equal(st.mean, 55);
  assert.equal(st.cvar, 95);
  assert.ok(Math.abs(st.p90 - 91) < 1e-9);
});
