import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
const P = createRequire(import.meta.url)("../../api/_lib/pvgis.js");

test("query validation and rounding", () => {
  assert.ok(P.parseQuery({}).error);
  assert.ok(P.parseQuery({ lat: "10", lon: "10" }).error); // outside Europe
  const { params } = P.parseQuery({ lat: "52.5211", lon: "13.4049", angle: "99", aspect: "-200" });
  assert.deepEqual(params, { lat: 52.52, lon: 13.4, angle: 90, aspect: -180, loss: 14 });
});

test("request URL targets PVGIS 5.3 hourly series for 1 kWp", () => {
  const u = new URL(P.buildUrl({ lat: 52.52, lon: 13.4, angle: 15, aspect: 0, loss: 14 }));
  assert.equal(u.origin + u.pathname, "https://re.jrc.ec.europa.eu/api/v5_3/seriescalc");
  assert.equal(u.searchParams.get("peakpower"), "1");
  assert.equal(u.searchParams.get("pvcalculation"), "1");
  assert.equal(u.searchParams.get("outputformat"), "json");
});

test("summary: mean kWh per kWp by month and UTC hour, annual yield", () => {
  const hourly = [];
  for (const y of [2021, 2022]) for (const d of ["0115", "0116"]) for (let h = 0; h < 24; h++) {
    hourly.push({ time: `${y}${d}:${String(h).padStart(2, "0")}10`, P: h === 11 ? 500 : 0 });
  }
  hourly.push({ time: "20210701:1210", P: 800 });
  const s = P.summarize({ inputs: { meteo_data: { radiation_db: "PVGIS-SARAH3" } }, outputs: { hourly } });
  assert.equal(s.profile_kwh_per_kwp[0][11], 0.5); // 0.5 kWh on each of 4 January days
  assert.equal(s.profile_kwh_per_kwp[0][10], 0);
  assert.equal(s.profile_kwh_per_kwp[6][12], 0.8);
  assert.deepEqual(s.years, [2021, 2022]);
  assert.equal(s.annual_kwh_per_kwp, Math.round((0.5 * 4 + 0.8) / 2));
  assert.equal(s.radiation_db, "PVGIS-SARAH3");
  assert.throws(() => P.summarize({ outputs: {} }));
});
