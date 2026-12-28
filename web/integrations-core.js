/* GridPulse Feed helpers: config snippets for evcc / Home Assistant and live price picks.
   Pure functions, shared by integrations.js and the node tests. */
"use strict";
(function (root) {
  const SITE = "https://gridpulse-ev.vercel.app";

  function feedUrls(zone, base = SITE) {
    return { json: `${base}/feed/v1/${zone}.json`, evcc: `${base}/feed/v1/${zone}.evcc.json` };
  }

  function snippets(zone, base = SITE) {
    const u = feedUrls(zone, base);
    const evcc = [
      "tariffs:",
      "  currency: EUR",
      "  grid:",
      "    type: custom",
      "    forecast:",
      "      source: http",
      `      uri: ${u.evcc}`,
    ].join("\n");
    const ha = [
      "# configuration.yaml",
      "sensor:",
      "  - platform: rest",
      `    name: GridPulse price ${zone}`,
      `    resource: ${u.json}`,
      "    scan_interval: 900",
      '    unit_of_measurement: "EUR/kWh"',
      "    value_template: >",
      "      {% set now = utcnow().strftime('%Y-%m-%dT%H:00:00Z') %}",
      "      {% set r = value_json.rates | selectattr('start', 'eq', now) | list %}",
      "      {{ r[0].value if r else 'unavailable' }}",
      "    json_attributes:",
      "      - rates",
      "      - cheapest_windows",
      "      - forecast_day",
      "      - estimated",
    ].join("\n");
    const curl = `curl -s ${u.json} | jq '.cheapest_windows'`;
    return { evcc, ha, curl, urls: u };
  }

  /** The rate covering `now`, or null. */
  function currentRate(rates, now = new Date()) {
    const t = now.getTime();
    return rates.find((r) => Date.parse(r.start) <= t && t < Date.parse(r.end)) || null;
  }

  /** Cheapest block of `hours` consecutive rates starting at or after the current hour. */
  function cheapestFrom(rates, hours, now = new Date()) {
    const hourStart = Math.floor(now.getTime() / 3600e3) * 3600e3;
    const future = rates.filter((r) => Date.parse(r.start) >= hourStart && r.value != null);
    let best = null;
    for (let i = 0; i + hours <= future.length; i++) {
      const block = future.slice(i, i + hours);
      if (Date.parse(block[hours - 1].start) - Date.parse(block[0].start) !== (hours - 1) * 3600e3) continue;
      const avg = block.reduce((a, r) => a + r.value, 0) / hours;
      if (!best || avg < best.avg) {
        best = { start: block[0].start, end: block[hours - 1].end, avg,
                 includesForecast: block.some((r) => r.type === "forecast") };
      }
    }
    return best;
  }

  /** Saving from charging `kwh` in the cheapest block instead of starting now (EUR). */
  function savingVsNow(rates, kwh, kw, now = new Date()) {
    const hours = Math.max(1, Math.ceil(kwh / kw));
    const best = cheapestFrom(rates, hours, now);
    const hourStart = Math.floor(now.getTime() / 3600e3) * 3600e3;
    const immediate = rates.filter((r) => Date.parse(r.start) >= hourStart && r.value != null).slice(0, hours);
    if (!best || immediate.length < hours) return null;
    const nowAvg = immediate.reduce((a, r) => a + r.value, 0) / hours;
    return { hours, best, nowAvg, saving: (nowAvg - best.avg) * kwh };
  }

  const api = { SITE, feedUrls, snippets, currentRate, cheapestFrom, savingVsNow };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.GPFeed = api;
})(typeof window !== "undefined" ? window : globalThis);
