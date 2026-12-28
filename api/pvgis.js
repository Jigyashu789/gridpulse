// Vercel serverless function: on-site solar yield profile for a location and roof from PVGIS.
// GET /api/pvgis?lat=52.52&lon=13.40&angle=15&aspect=0&loss=14
// Cached at the edge for 30 days (inputs are rounded so nearby requests share the cache).
"use strict";
const { parseQuery, buildUrl, summarize } = require("./_lib/pvgis");

module.exports = async (req, res) => {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).json({ error: "method not allowed" });
  }
  const { params, error } = parseQuery(req.query || {});
  if (error) return res.status(400).json({ error });
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 25000);
    const r = await fetch(buildUrl(params), { signal: ctrl.signal, headers: { accept: "application/json" } });
    clearTimeout(timer);
    if (!r.ok) {
      const text = (await r.text()).slice(0, 200);
      return res.status(r.status === 400 ? 400 : 502).json({ error: `PVGIS ${r.status}: ${text}` });
    }
    const out = { ...summarize(await r.json()), params };
    res.setHeader("Cache-Control", "public, s-maxage=2592000, stale-while-revalidate=86400");
    return res.status(200).json(out);
  } catch (err) {
    const detail = err.name === "AbortError" ? "timed out" : `${err.name}: ${err.message}${err.cause ? " (" + (err.cause.code || err.cause.message) + ")" : ""}`;
    console.error("pvgis failed", detail);
    return res.status(502).json({ error: "solar data service unavailable, please try again", detail });
  }
};
