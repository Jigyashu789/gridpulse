import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
const R = createRequire(import.meta.url)("../../web/roi-core.js");

const day = (d, price) => Array.from({ length: 24 }, (_, hour) => ({ day: d, hour, price: price(hour) }));
const fleet = { vans: 2, kwh: 20, kw: 10, hin: 22, hout: 2 };

test("plug-in pays the first hours, smart charging the cheapest", () => {
  const pts = [...day("2026-01-01", (h) => (h === 22 ? 300 : 200)), ...day("2026-01-02", () => 100)];
  const [n] = R.replay(pts, fleet);
  assert.ok(Math.abs(n.dumb - 10) < 1e-9);  // 2 vans x 10 kWh x (300 + 200) EUR/MWh
  assert.ok(Math.abs(n.smart - 4) < 1e-9);  // 2 vans x 10 kWh x (100 + 100) EUR/MWh
});

test("missing prices, short nights and gaps between days are skipped", () => {
  const a = day("2026-01-01", () => 100), b = day("2026-01-02", () => 100), d = day("2026-01-04", () => 100);
  assert.equal(R.replay([...a, ...b, ...d], fleet).length, 1);
  b[0].price = null;
  assert.equal(R.replay([...a, ...b], fleet).length, 0);
  assert.equal(R.replay([...a, ...day("2026-01-02", () => 100).slice(1)], fleet).length, 0);
});

test("summary annualises the average night and groups by month", () => {
  const s = R.summary([{ day: "2026-01-31", dumb: 10, smart: 6 }, { day: "2026-02-01", dumb: 20, smart: 12 }]);
  assert.equal(s.yearly, 6 * 365);
  assert.equal(s.pct, 40);
  assert.deepEqual(s.months.map((m) => m.month), ["2026-01", "2026-02"]);
});
