/* GridPulse hero map: dotted Europe (Natural Earth 1:50m land, 0.375 x 0.3 degree grid)
 * with the five bidding zones as live nodes labelled with tomorrow's average forecast price.
 * Dots near each node take its price colour; interconnector pulses run from the cheaper to
 * the more expensive zone, the direction cross-border power flows. Click a node to select. */
(function () {
  "use strict";
  const MASK = {
    lon0: -11, lon1: 25, lat0: 59, lat1: 41, cols: 96, rows: 60,
    data: [
      "00000800000ffc1ffff0006f",
      "0000b800000ff81fffc0007f",
      "0019f0000001f00fffc000c1",
      "0011e00000000007ffc08003",
      "004bcf0000000007ffc200c3",
      "000bff0000000183ff8201e3",
      "0003ff0000000f83ff8003f7",
      "0007fe0000001f81ffc007ff",
      "0005f80000001fc1ff4007ff",
      "0001780000001f81f90007ff",
      "000aff0000001f46e00007ff",
      "00037f8000001edcf00003ff",
      "0060ff8000000edc000003ff",
      "01fcf7c000000f0400001bff",
      "03fc0fc000000700001e3fff",
      "03fc4ff000000fe3c07fffff",
      "1ff803f8000007cfe7ffffff",
      "1ff807f800000dffefffffff",
      "3ff807fc0000ffffffffffff",
      "07f83ffc000fffffffffffff",
      "0ff83fff803fffffffffffff",
      "0ff81fffc03fffffffffffff",
      "3ff03fffc07fffffffffffff",
      "3f00ffff80ffffffffffffff",
      "2c003dff00ffffffffffffff",
      "000007ff83ffffffffffffff",
      "00003fff0fffffffffffffff",
      "00007f803fffffffffffffff",
      "0000f0007fffffffffffffff",
      "000300007fffffffffffffff",
      "00000001ffffffffffffffff",
      "000000c3ffffffffffffffff",
      "0000017fffffffffffffffff",
      "0000007fffffffffffffffff",
      "00003c3fffffffffffffffff",
      "00003fffffffffffffffffff",
      "00007fffffffffffffffffff",
      "00000fffffffffffffffffff",
      "000001ffffffffffffffffff",
      "000000ffffffffffffffffff",
      "000000ffffffffffffffffff",
      "000000ffffffffffffffffff",
      "0000003fffffffffffffffff",
      "0000003fffffffffffffffff",
      "0000003fffffffff3fffffff",
      "0000003ffffffffc7fffffff",
      "0000003ffffffffc2fffffff",
      "0000003ffffffffc07ffffff",
      "0000003ffffffffc07ffffff",
      "0000003fffffe1fe03ffffff",
      "0000003fffffc07f01ffffff",
      "01fe007fffff007fc0ffffff",
      "07fffffffc0e007fc01fffff",
      "07fffffffc00023fc03fffff",
      "07fffffffc00061fe003ffff",
      "03fffffffc000e0ff001ffff",
      "03fffffffc000607f800ffff",
      "03fffffff8000403ff003fff",
      "03ffffffe0000401ff007fff",
      "03ffffff800002003fc07fff"
    ],
  };
  // Nodes come from markets.json (hub city coordinates); links/labels from markets.js.
  let NODES = {}, LINKS = [];
  const KX = Math.cos((50 * Math.PI) / 180); // horizontal squeeze for a natural look at 50 degrees N
  const reduce = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  function colour(k) { // 0 cheap (teal) -> 0.5 amber -> 1 expensive (red)
    const a = [60, 207, 180], b = [245, 183, 0], c = [255, 107, 107];
    const [p, q, t] = k < 0.5 ? [a, b, k * 2] : [b, c, (k - 0.5) * 2];
    return p.map((v, i) => Math.round(v + (q[i] - v) * t));
  }

  function mount(canvas, opts) {
    const ctx = canvas.getContext("2d");
    let markets = {}, active = opts.active, W = 0, H = 0, dpr = 1, s = 1, ox = 0, oy = 0, pulses = [], raf = 0, hover = null;
    const land = [];
    MASK.data.forEach((hex, r) => {
      const bits = hex.split("").map((h) => parseInt(h, 16).toString(2).padStart(4, "0")).join("");
      for (let c = 0; c < MASK.cols; c++) if (bits[c] === "1") land.push({
        lon: MASK.lon0 + (c + 0.5) * (MASK.lon1 - MASK.lon0) / MASK.cols,
        lat: MASK.lat0 - (r + 0.5) * (MASK.lat0 - MASK.lat1) / MASK.rows });
    });
    const P = (lon, lat) => [ox + (lon - MASK.lon0) * KX * s, oy + (MASK.lat0 - lat) * s];

    function layout() {
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      W = canvas.clientWidth; H = canvas.clientHeight;
      canvas.width = W * dpr; canvas.height = H * dpr;
      const spanX = (MASK.lon1 - MASK.lon0) * KX, spanY = MASK.lat0 - MASK.lat1;
      const pad = 16; // room for labels of nodes near the edge (e.g. NO2)
      s = Math.min(W / spanX, (H - 2 * pad) / spanY);
      ox = (W - spanX * s) / 2; oy = pad + (H - 2 * pad - spanY * s) / 2;
    }

    function priceK(zone) {
      const vals = Object.values(markets).map((m) => m.avg_p50).filter((v) => v != null);
      const m = markets[zone];
      if (!m || m.avg_p50 == null || vals.length < 2) return 0.5;
      const lo = Math.min(...vals), hi = Math.max(...vals);
      return hi > lo ? (m.avg_p50 - lo) / (hi - lo) : 0.5;
    }

    function nearestNode(lon, lat) {
      let best = null, bd = 1e9;
      for (const [z, n] of Object.entries(NODES)) {
        const d = Math.hypot((lon - n.lon) * KX, lat - n.lat);
        if (d < bd) { bd = d; best = z; }
      }
      return [best, bd];
    }

    function spawn(now) {
      if (LINKS.length && pulses.length < 10 && Math.random() < 0.1) {
        const [a, b] = LINKS[(Math.random() * LINKS.length) | 0];
        const pa = markets[a] && markets[a].avg_p50, pb = markets[b] && markets[b].avg_p50;
        const [from, to] = pa != null && pb != null && pa > pb ? [b, a] : [a, b];
        pulses.push({ from, to, born: now, dur: 1100 + Math.random() * 700 });
      }
    }

    function draw(now) {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, W, H);
      const r = Math.max(1, Math.min(2.2, s * 0.11));
      for (const p of land) {
        const [x, y] = P(p.lon, p.lat);
        const [z, d] = nearestNode(p.lon, p.lat);
        const near = Math.max(0, 1 - d / 2.4);
        if (near > 0 && markets[z]) {
          const [cr, cg, cb] = colour(priceK(z));
          ctx.fillStyle = `rgba(${cr},${cg},${cb},${0.18 + 0.5 * near * (z === active ? 1 : 0.7)})`;
        } else ctx.fillStyle = "rgba(139,152,168,0.28)";
        ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
      }
      for (const [a, b] of LINKS) {
        const [x1, y1] = P(NODES[a].lon, NODES[a].lat), [x2, y2] = P(NODES[b].lon, NODES[b].lat);
        ctx.strokeStyle = a === active || b === active ? "rgba(245,183,0,0.55)" : "rgba(245,183,0,0.22)";
        ctx.lineWidth = a === active || b === active ? 1.5 : 1;
        ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
      }
      pulses = pulses.filter((p) => now < p.born + p.dur);
      for (const p of pulses) {
        const k = (now - p.born) / p.dur;
        const [x1, y1] = P(NODES[p.from].lon, NODES[p.from].lat), [x2, y2] = P(NODES[p.to].lon, NODES[p.to].lat);
        for (let i = 0; i < 7; i++) {
          const kk = Math.max(0, k - i * 0.03);
          ctx.fillStyle = `rgba(255,224,130,${0.95 - i * 0.13})`;
          ctx.beginPath(); ctx.arc(x1 + (x2 - x1) * kk, y1 + (y2 - y1) * kk, 2.4 - i * 0.28, 0, Math.PI * 2); ctx.fill();
        }
      }
      const beat = reduce ? 0.6 : (Math.sin(now / 520) + 1) / 2;
      ctx.font = `600 ${W < 380 ? 10 : 11}px Inter, system-ui, sans-serif`;
      for (const [z, n] of Object.entries(NODES)) {
        const [x, y] = P(n.lon, n.lat), on = z === active, hv = z === hover;
        const [cr, cg, cb] = colour(priceK(z));
        const g = ctx.createRadialGradient(x, y, 0, x, y, on ? 18 + 7 * beat : 11);
        g.addColorStop(0, `rgba(${cr},${cg},${cb},${on ? 0.6 : 0.35})`); g.addColorStop(1, `rgba(${cr},${cg},${cb},0)`);
        ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, on ? 30 : 15, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = `rgb(${cr},${cg},${cb})`;
        ctx.beginPath(); ctx.arc(x, y, on || hv ? 5 : 3.6, 0, Math.PI * 2); ctx.fill();
        if (on) { ctx.strokeStyle = "rgba(255,255,255,0.85)"; ctx.lineWidth = 1.5; ctx.stroke(); }
        const m = markets[z];
        const text = m && m.avg_p50 != null ? `${z} ${Math.round(m.avg_p50)}` : z;
        const tw = ctx.measureText(text).width;
        const off = { right: [9, 4], left: [-9 - tw, 4], up: [-tw / 2, -11], down: [-tw / 2, 19],
          upright: [7, -8], downleft: [-7 - tw, 17] }[n.label] || [9, 4];
        const lx = x + off[0], ly = y + off[1];
        ctx.fillStyle = "rgba(13,17,23,0.75)";
        ctx.fillRect(lx - 3, ly - 11, tw + 6, 15);
        ctx.fillStyle = on ? "#ffffff" : "#c8d2dd";
        ctx.fillText(text, lx, ly);
      }
      if (!reduce) { spawn(now); raf = requestAnimationFrame(draw); }
    }

    function pick(e) {
      const rect = canvas.getBoundingClientRect(), mx = e.clientX - rect.left, my = e.clientY - rect.top;
      let best = null, bd = 22;
      for (const [z, n] of Object.entries(NODES)) {
        const [x, y] = P(n.lon, n.lat), d = Math.hypot(x - mx, y - my);
        if (d < bd) { bd = d; best = z; }
      }
      return best;
    }
    canvas.addEventListener("pointermove", (e) => { hover = pick(e); canvas.style.cursor = hover ? "pointer" : "default"; if (reduce) draw(performance.now()); });
    canvas.addEventListener("pointerleave", () => { hover = null; });
    canvas.addEventListener("click", (e) => { const z = pick(e); if (z && opts.onSelect) opts.onSelect(z); });
    let to = 0;
    window.addEventListener("resize", () => { clearTimeout(to); to = setTimeout(() => { layout(); if (reduce) draw(performance.now()); }, 120); });
    layout();
    if (reduce) draw(performance.now()); else raf = requestAnimationFrame(draw);

    return {
      setMarkets(list) {
        const ok = list.filter((m) => m.available && m.lat != null && m.lon != null);
        markets = Object.fromEntries(ok.map((m) => [m.zone, m]));
        const labels = window.GP_LABELS || {};
        NODES = Object.fromEntries(ok.map((m) => [m.zone, { lat: m.lat, lon: m.lon, label: labels[m.zone] || "right" }]));
        LINKS = (window.GP_LINKS || []).filter(([a, b]) => NODES[a] && NODES[b]);
        if (reduce) draw(performance.now());
      },
      setActive(zone) { active = zone; if (reduce) draw(performance.now()); },
    };
  }

  window.EuropeMap = { mount };
})();
