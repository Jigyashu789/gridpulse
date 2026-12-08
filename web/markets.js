/* Shared market selection for all GridPulse pages: reads data/markets.json, remembers the
 * chosen market (URL ?market= first, then this browser), and loads its data bundle. */
"use strict";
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

  return { index, bind, site, remember: store.set };
})();
