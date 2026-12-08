import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
const A = createRequire(import.meta.url)("../../web/assistant-core.js");

const fleet = () => [{ name: "Van 01", arrive: 17, depart: 6, kwh: 55, kw: 11 }, { name: "Van 03", arrive: 18, depart: 7, kwh: 62, kw: 11 },
  { name: "Truck 02", arrive: 22, depart: 6, kwh: 160, kw: 50 }];

test("parse: add vehicles with profile", () => {
  const [c] = A.parse("add two vans with 50kWh on 11 kW, arriving at 19 and leaving at 6", fleet());
  assert.deepEqual(c, { name: "add_vehicles", args: { count: 2, name_prefix: "van", kwh: 50, kw: 11, arrive: 19, depart: 6 } });
});

test("parse: update departure and energy by loose name", () => {
  assert.deepEqual(A.parse("Truck 2 leaves at 4 tomorrow", fleet()), [{ name: "update_vehicle", args: { name: "truck 2", depart: 4 } }]);
  assert.deepEqual(A.parse("van 3 needs 70 kwh", fleet()), [{ name: "update_vehicle", args: { name: "van 3", kwh: 70 } }]);
});

test("parse: grid, risk, market, remove, explain", () => {
  assert.deepEqual(A.parse("set the grid limit to 120 kW", fleet()), [{ name: "set_grid_limit", args: { kw: 120 } }]);
  assert.deepEqual(A.parse("protect us against price spikes", fleet()), [{ name: "set_risk_preference", args: { preference: "protect" } }]);
  assert.deepEqual(A.parse("switch to France", fleet()), [{ name: "set_market", args: { zone: "FR" } }]);
  assert.deepEqual(A.parse("remove van 1", fleet()), [{ name: "remove_vehicle", args: { name: "van 1" } }]);
  assert.equal(A.parse("why are prices high tomorrow?", fleet())[0].name, "get_price_outlook");
  assert.deepEqual(A.parse("hello there", fleet()), []);
});

test("execute: tools edit the state and report clearly", () => {
  const s = { fleet: fleet(), grid: 150, risk: "expected", market: "DE-LU" };
  assert.match(A.execute(s, "add_vehicles", { count: 2, name_prefix: "vans", kwh: 40 }).message, /Van 04, Van 05/);
  assert.equal(s.fleet.length, 5);
  assert.equal(A.execute(s, "update_vehicle", { name: "truck 2", depart: 4 }).ok, true);
  assert.equal(s.fleet[2].depart, 4);
  assert.equal(A.execute(s, "remove_vehicle", { name: "van 99" }).ok, false);
  A.execute(s, "set_grid_limit", { kw: 90 }); assert.equal(s.grid, 90);
  assert.equal(A.execute(s, "set_market", { zone: "XX" }).ok, false);
  assert.ok(A.TOOLS.every((t) => t.name && t.parameters.type === "object"));
});
