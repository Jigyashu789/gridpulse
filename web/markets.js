/* Shared market selection for all GridPulse pages: reads data/markets.json, remembers the
 * chosen market (URL ?market= first, then this browser), and loads its data bundle. */
"use strict";
/* Cross-border interconnectors between supported bidding zones (drawn on the maps). */
window.GP_LINKS = [
  ["DE-LU", "NL"], ["DE-LU", "BE"], ["DE-LU", "FR"], ["DE-LU", "AT"], ["DE-LU", "CH"], ["DE-LU", "CZ"],
  ["DE-LU", "PL"], ["DE-LU", "DK1"], ["DE-LU", "DK2"], ["DE-LU", "SE4"], ["DE-LU", "NO2"], ["NL", "BE"],
  ["NL", "DK1"], ["NL", "NO2"], ["BE", "FR"], ["FR", "CH"], ["FR", "IT-North"], ["AT", "CH"], ["AT", "CZ"],
  ["AT", "HU"], ["AT", "SI"], ["AT", "IT-North"], ["CH", "IT-North"], ["CZ", "PL"], ["PL", "SE4"],
  ["DK1", "DK2"], ["DK1", "NO2"], ["DK2", "SE4"], ["HU", "SI"], ["SI", "IT-North"],
];
/* Where each market's label sits relative to its node on the Europe map (avoids overlaps). */
window.GP_LABELS = { "DE-LU": "up", NL: "left", BE: "left", FR: "left", AT: "down", CH: "right", CZ: "right",
  DK1: "left", DK2: "downleft", SE4: "upright", NO2: "right", PL: "right", HU: "right", SI: "down", "IT-North": "down" };
window.GPMarkets = (function () {
  const KEY = "gp_market";
  const store = {
    get() { try { return localStorage.getItem(KEY); } catch { return null; } },
    set(v) { try { localStorage.setItem(KEY, v); } catch { /* storage unavailable */ } },
  };

  async function index() {
    try {
      const r = await fetch("data/markets.json", { cache: "no-cache" });
      if (!r.ok) throw new Error(r.status);
      return await r.json();
    } catch {
      return { default: "DE-LU", markets: [{ zone: "DE-LU", name: "Germany–Luxembourg", available: true }] };
    }
  }

  function chosen(idx) {
    const avail = idx.markets.filter((m) => m.available).map((m) => m.zone);
    const fromUrl = new URLSearchParams(location.search).get("market");
    for (const z of [fromUrl, store.get(), idx.default, avail[0]]) if (z && avail.includes(z)) return z;
    return avail[0] || idx.default;
  }

  /** Fill a <select>, call onChange(zone) now and whenever the user switches market. */
  async function bind(select, onChange) {
    const idx = await index();
    const zone = chosen(idx);
    select.innerHTML = idx.markets.map((m) =>
      `<option value="${m.zone}" ${m.available ? "" : "disabled"} ${m.zone === zone ? "selected" : ""}>${m.name}${m.available ? "" : " (coming soon)"}</option>`).join("");
    select.addEventListener("change", () => {
      store.set(select.value);
      if (window.GridMap) window.GridMap.setMarket(select.value);
      const u = new URL(location.href); u.searchParams.set("market", select.value);
      history.replaceState(null, "", u);
      onChange(select.value);
    });
    if (window.GridMap) window.GridMap.setMarket(zone);
    await onChange(zone);
    return idx;
  }

  async function site(zone) {
    if (window.GridMap) window.GridMap.setMarket(zone);
    const r = await fetch(`data/${encodeURIComponent(zone)}/site.json`, { cache: "no-cache" });
    if (!r.ok) throw new Error(`no data for ${zone} (${r.status})`);
    return r.json();
  }

  /** How a forecast's market day relates to today in the market's time zone:
   *  "tomorrow", "today", or a past day when the daily update is late. */
  function dayLabel(marketDay, tz, now = new Date()) {
    const today = new Intl.DateTimeFormat("en-CA", { timeZone: tz || "Europe/Berlin" }).format(now);
    const diff = Math.round((Date.parse(marketDay) - Date.parse(today)) / 86400000);
    if (diff === 1) return { text: "tomorrow", stale: false, diff };
    if (diff === 0) return { text: "today", stale: false, diff };
    if (diff > 1) return { text: `in ${diff} days`, stale: false, diff };
    return { text: "latest available", stale: true, diff };
  }

  /** Short note when a forecast was made while the price source was down. */
  function estimateNote(f) {
    const e = f && f.estimated;
    if (!e) return "";
    const days = Math.max(1, Math.round(e.missing_price_hours / 24));
    return `estimate: market prices delayed ${days} day${days > 1 ? "s" : ""}, less accurate than usual`;
  }

  return { index, bind, site, dayLabel, estimateNote, remember: store.set };
})();
