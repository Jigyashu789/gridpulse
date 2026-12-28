// PVGIS (EU Joint Research Centre) helpers: request URL and a compact summary of the
// hourly PV time series. PVGIS data is free with no restrictions on use; the API does not
// allow browser (AJAX) calls, so /api/pvgis calls it server-side and caches the result.
"use strict";

const BASE = "https://re.jrc.ec.europa.eu/api/v5_3/seriescalc";
const YEARS = [2023, 2023]; // latest year in PVGIS 5.3 (one year keeps the response fast)

function clamp(v, lo, hi) { return Math.min(hi, Math.max(lo, v)); }

/** Validate and normalise query input. Returns {params} or {error}. */
function parseQuery(q) {
  const num = (k, d) => (q[k] === undefined || q[k] === "" ? d : Number(q[k]));
  const lat = num("lat"), lon = num("lon");
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return { error: "lat and lon are required" };
  if (lat < 34 || lat > 72 || lon < -25 || lon > 45) return { error: "location must be in Europe" };
  const angle = num("angle", 15), aspect = num("aspect", 0), loss = num("loss", 14);
  if (![angle, aspect, loss].every(Number.isFinite)) return { error: "angle, aspect and loss must be numbers" };
  return {
    params: {
      lat: Math.round(lat * 100) / 100, lon: Math.round(lon * 100) / 100,
      angle: Math.round(clamp(angle, 0, 90)), aspect: Math.round(clamp(aspect, -180, 180)),
      loss: Math.round(clamp(loss, 0, 40)),
    },
  };
}

function buildUrl(p) {
  const qs = new URLSearchParams({
    lat: p.lat, lon: p.lon, angle: p.angle, aspect: p.aspect, loss: p.loss,
    peakpower: 1, pvcalculation: 1, pvtechchoice: "crystSi", mountingplace: "building",
    startyear: YEARS[0], endyear: YEARS[1], outputformat: "json",
  });
  return `${BASE}?${qs}`;
}

/** Reduce PVGIS hourly output (1 kWp, P in W) to the mean kWh per kWp for each month and
 *  UTC hour (12 x 24), plus the mean annual yield. */
function summarize(payload) {
  const rows = payload && payload.outputs && payload.outputs.hourly;
  if (!Array.isArray(rows) || !rows.length) throw new Error("PVGIS returned no hourly data");
  const sum = Array.from({ length: 12 }, () => new Array(24).fill(0));
  const days = Array.from({ length: 12 }, () => new Set());
  const years = new Set();
  let total = 0;
  for (const r of rows) {
    // time is "YYYYMMDD:HHMM" in UTC; the value applies to that hour
    const t = String(r.time);
    const y = +t.slice(0, 4), m = +t.slice(4, 6) - 1, d = +t.slice(6, 8), h = +t.slice(9, 11);
    if (!(m >= 0 && m < 12 && h >= 0 && h < 24)) continue;
    const kwh = Math.max(0, Number(r.P) || 0) / 1000;
    sum[m][h] += kwh; total += kwh;
    days[m].add(`${y}-${d}`); years.add(y);
  }
  const profile = sum.map((hours, m) => hours.map((v) => (days[m].size ? +(v / days[m].size).toFixed(5) : 0)));
  const inputs = payload.inputs || {};
  return {
    source: "PVGIS 5.3, European Commission Joint Research Centre",
    years: [...years].sort(),
    annual_kwh_per_kwp: Math.round(total / Math.max(1, years.size)),
    profile_kwh_per_kwp: profile, // [month][utc hour], mean per day
    radiation_db: inputs.meteo_data && inputs.meteo_data.radiation_db,
  };
}

module.exports = { parseQuery, buildUrl, summarize, BASE };
