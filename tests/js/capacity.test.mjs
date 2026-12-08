import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
const req = createRequire(import.meta.url);
const P = req("../../web/planner-core.js");
const C = req("../../web/capacity-core.js");

const localUtc = (ms) => { const d = new Date(ms); return { date: d.toISOString().slice(0, 10), hour: d.getUTCHours(), dow: (d.getUTCDay() + 6) % 7 }; };

test("tiered optimise avoids the surcharged band when the booked capacity suffices", () => {
  const hours = Array.from({ length: 24 }, (_, j) => ({ day: j < 12 ? 0 : 1, hour: (12 + j) % 24, price: j === 14 ? 10 : 100 }));
  const fleet = [{ name: "a", arrive: 12, depart: 11, kwh: 40, kw: 40 }];
  // booked 20 kW at +50, above that +500 EUR/MWh: cheapest is 20 kW in the cheap hour + 20 kW elsewhere
  const p = P.optimise(fleet, hours, 100, [{ cap: 20, adder: 50 }, { cap: 80, adder: 500 }]);
  assert.ok(Math.abs(p.peakKw - 20) < 1e-6);
  assert.ok(Math.abs(p.load[14] - 20) < 1e-6);
});

test("nights are cut at local noon and weekday filter drops Fri/Sat nights", () => {
  const start = Date.UTC(2026, 10, 2, 0); // Monday
  const history = { start: new Date(start).toISOString(), step_minutes: 60, price: Array.from({ length: 24 * 8 }, (_, i) => 50 + (i % 24)) };
  const all = C.buildNights(history, localUtc);
  assert.equal(all.length, 7);
  assert.equal(all[0].hours[0].hour, 12);
  assert.equal(all[0].hours[12].day, 1);
  const wd = C.buildNights(history, localUtc, { weekdaysOnly: true });
  assert.equal(wd.length, 5);
});

test("capacity sweep: booking lower trades fixed cost against surcharge; demand case honours limit", () => {
  const start = Date.UTC(2026, 10, 2, 0);
  const prices = Array.from({ length: 24 * 11 }, (_, i) => ([2, 3, 4].includes(i % 24) ? 20 : 120));
  const history = { start: new Date(start).toISOString(), step_minutes: 60, price: prices };
  const nights = C.buildNights(history, localUtc);
  const fleet = [{ name: "a", arrive: 18, depart: 6, kwh: 60, kw: 22 }, { name: "b", arrive: 18, depart: 6, kwh: 60, kw: 22 }];
  const t = { energyCt: 5, demandEurPerKw: 20, ap1Ct: 4, overrunFactor: 2.5, capacityEurPerKw: 40 };
  const un = C.unmanaged(fleet, nights, 100);
  assert.ok(Math.abs(un.peak - 44) < 1e-6);
  const d = C.annualDemand(C.demandCase(fleet, nights, 30, t), nights.length, 365, t);
  assert.ok(d.peak <= 30 + 1e-6 && d.feasible);
  const lowBook = C.annualCapacity(C.capacityCase(fleet, nights, 20, 100, t), nights.length, 365, t);
  const highBook = C.annualCapacity(C.capacityCase(fleet, nights, 44, 100, t), nights.length, 365, t);
  assert.ok(lowBook.overKwh > 0 && highBook.overKwh === 0);
  assert.ok(lowBook.fixedEur < highBook.fixedEur);
  const cands = C.candidates(fleet, 100, 44);
  assert.ok(cands[0] >= 1 && cands.at(-1) === 44);
});
