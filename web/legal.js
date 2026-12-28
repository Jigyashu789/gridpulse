/* Fills operator details on /privacy and /legal from legal.json. Until the details are set,
   the pages say so instead of showing placeholders. */
"use strict";
(async () => {
  let cfg = {};
  try { cfg = await (await fetch("/legal.json", { cache: "no-store" })).json(); } catch { /* keep empty */ }
  const missing = !cfg.operator || !cfg.address || !cfg.email;
  document.querySelectorAll("[data-legal]").forEach((el) => {
    const k = el.dataset.legal, v = cfg[k];
    if (k === "email" && v) { el.innerHTML = ""; const a = document.createElement("a"); a.href = "mailto:" + v; a.textContent = v; el.append(a); }
    else if (v) el.textContent = v;
    else el.textContent = el.dataset.fallback || "being added";
  });
  document.querySelectorAll("[data-if-missing]").forEach((el) => { el.hidden = !missing; });
  document.querySelectorAll("[data-if-rep]").forEach((el) => { el.hidden = !cfg.eu_representative; });
  const u = document.getElementById("updated"); if (u && cfg.updated) u.textContent = cfg.updated;
})();
