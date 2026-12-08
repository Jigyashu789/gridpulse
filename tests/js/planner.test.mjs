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
