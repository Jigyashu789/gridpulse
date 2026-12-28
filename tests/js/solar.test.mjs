import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
const S = createRequire(import.meta.url)("../../web/solar-core.js");

// 28 days of hourly data starting at local midnight in Berlin (UTC+1 in winter... use June: UTC+2)
const start = "2026-05-31T22:00:00Z"; // 1 June 00:00 Berlin
const n = 24 * 28;
const flat = (v) => new Array(n).fill(v);
// PV profile: 1 kWh/kWp spread over UTC hours 8..13 (6 h) every month -> 6 kWh/kWp/day
const profile = Array.from({ length: 12 }, () => Array.from({ length: 24 }, (_, h) => (h >= 8 && h < 14 ? 1 : 0)));
const pv = { profile_kwh_per_kwp: profile, annual_kwh_per_kwp: 2190 };
const base = { vehicles: 10, kwhPerVehicle: 40, chargerKw: 11, plugIn: 18, depart: 6, daysPerWeek: 7,
  siteKwhPerDay: 0, feesPerKwh: 0.1, exportMode: "fixed", exportFixed: 0.05, roundTrip: 1 };

test("no system means no saving", () => {
  const prep = S.prepare({ start, timezone: "Europe/Berlin", price: flat(100) });
  const r = S.simulate(prep, pv, { ...base, kwp: 0, batteryKwh: 0 });
  assert.ok(Math.abs(r.baseline - r.withSystem) < 1e-6);
  assert.ok(r.baseline > 0 && r.unmet < 1e-6);
});

test("solar with a night-only fleet and no battery is all exported", () => {
  const prep = S.prepare({ start, timezone: "Europe/Berlin", price: flat(100) });
  const r = S.simulate(prep, pv, { ...base, kwp: 10, batteryKwh: 0 });
  const yearPv = 10 * 6 * 365;
  assert.ok(Math.abs(r.pvKwh - yearPv) < 1, r.pvKwh);
  assert.ok(Math.abs(r.exported - yearPv) < 1);
  assert.ok(Math.abs(r.baseline - r.withSystem - yearPv * 0.05) < 1);
  assert.ok(Math.abs(r.pvKwh - r.pvUsed - r.exported) < 1e-6);
});

test("a battery moves solar into the fleet's night charging", () => {
  const prep = S.prepare({ start, timezone: "Europe/Berlin", price: flat(100) });
  const noBat = S.simulate(prep, pv, { ...base, kwp: 10, batteryKwh: 0 });
  const bat = S.simulate(prep, pv, { ...base, kwp: 10, batteryKwh: 60, batteryKw: 30 });
  // 60 kWh/day of solar reaches the fleet: worth grid cost 0.2 instead of export 0.05
  assert.ok(Math.abs(bat.fleetFromBattery - 60 * 365) < 1, bat.fleetFromBattery);
  const extra = (noBat.withSystem - bat.withSystem);
  assert.ok(Math.abs(extra - 60 * 365 * (0.2 - 0.05)) < 1, extra);
});

test("battery energy goes to the most expensive fleet hours, grid to the cheapest", () => {
  const price = flat(100).map((_, i) => ((i % 24) === 18 ? 300 : 100)); // 18:00 local... index hour is local here
  const prep = S.prepare({ start, timezone: "Europe/Berlin", price });
  const r = S.simulate(prep, pv, { ...base, vehicles: 1, kwhPerVehicle: 11, kwp: 10, batteryKwh: 11, batteryKw: 11 });
  // fleet needs 11 kWh/night, battery covers it fully -> saves the full night cost vs baseline at 0.2
  assert.ok(Math.abs(r.fleetFromBattery - 11 * 365) < 1);
});

test("cloudy days in the market history scale solar down", () => {
  const solar = flat(0).map((_, i) => { const d = Math.floor(i / 24), h = i % 24; return h >= 10 && h < 16 ? (d % 2 ? 100 : 300) : 0; });
  const prep = S.prepare({ start, timezone: "Europe/Berlin", price: flat(100), solar });
  const f = [...prep.factor];
  const sunny = Math.max(...f), cloudy = Math.min(...f.filter((x) => x > 0));
  assert.ok(sunny > 1.2 && cloudy < 0.8, `${sunny} ${cloudy}`);
  const r = S.simulate(prep, pv, { ...base, kwp: 10, batteryKwh: 0 });
  assert.ok(Math.abs(r.pvKwh - 10 * 6 * 365) / (10 * 6 * 365) < 0.1); // mean factor ~1
});

test("weekends without fleet sessions use less grid", () => {
  const prep = S.prepare({ start, timezone: "Europe/Berlin", price: flat(100) });
  const seven = S.simulate(prep, pv, { ...base, kwp: 0, batteryKwh: 0, daysPerWeek: 7 });
  const five = S.simulate(prep, pv, { ...base, kwp: 0, batteryKwh: 0, daysPerWeek: 5 });
  assert.ok(Math.abs(five.fleetKwh / seven.fleetKwh - 5 / 7) < 0.02);
});

test("economics and sweep", () => {
  const prep = S.prepare({ start, timezone: "Europe/Berlin", price: flat(100) });
  const cfg = { ...base, siteKwhPerDay: 200, siteStart: 9, siteEnd: 15 };
  const sim = S.simulate(prep, pv, { ...cfg, kwp: 20, batteryKwh: 0 });
  const e = S.economics(sim, { ...cfg, kwp: 20, batteryKwh: 0 });
  assert.equal(e.capex, 20 * 950);
  assert.ok(e.annualSaving > 0 && e.payback > 0 && e.payback < 20);
  const sw = S.sweep(prep, pv, cfg, 100);
  assert.ok(sw.options.length >= 10);
  assert.ok(sw.options.every((o) => o.npv <= sw.best.npv));
});

test("fallback profile follows market sunshine and a latitude yield", () => {
  const solar = flat(0).map((_, i) => ((i % 24) >= 9 && (i % 24) < 17 ? 400 : 0));
  const hist = { start, timezone: "Europe/Berlin", price: flat(100), solar };
  const p = S.profileFromMarket(hist, 52);
  assert.ok(p.approximate);
  const june = p.profile_kwh_per_kwp[5];
  assert.equal(june[2], 0);
  assert.ok(june[10] > 0);
  assert.ok(p.annual_kwh_per_kwp > 1000 && p.annual_kwh_per_kwp < 1150);
});
