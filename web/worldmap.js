/* GridPulse background: a dotted world map (Natural Earth land, 1.8 x 1.64 degree grid,
 * equirectangular) drawn on a fixed canvas, with the supported markets as glowing nodes,
 * interconnectors carrying current pulses, and occasional grid "sparks". Static when the
 * user prefers reduced motion. Exposes window.GridMap.setMarket(zone). */
(function () {
  "use strict";
  const MASK = {
    cols: 200, rows: 84, lat0: 80, lat1: -58,
    data: [
    "000000000040f7c1ffffff80003e0000000000f80000000000",
    "0000000004011f07ffffff80000c8000000000040000000000",
    "000000001d9cc0003fffff8000000000078000ffe000e00000",
    "00000001800000000fffff000000000030000fff8000000000",
    "00000003fe9d3e0003ffff000000000060307ffffff0300000",
    "800c00003fc39ff001ffff00000030003077ffffffffffb001",
    "007ffe7fdfe7ce7e00fffc000003fe000337ffffffffffffde",
    "c07ffffffeffee4f03ffc000000fffedfffbffffffffffffff",
    "fdfffffffffff01d83ff0170001ffe1fffffffffffffffffff",
    "107fffffffffee5f01f800f0003f7e7ffffffffffffffffffe",
    "00ffffffffff820600f0000000fcffffffffffffffffffffff",
    "00ffffffffff00780070000001fcffffffffffffffffffe5f0",
    "003e03fffffe00788000000001fc3ffffffffffffffffec600",
    "000c003fffff007f8000000040383fffffffffffffffc01c00",
    "0010001fffffe07fc00000004058ffffffffffffffff001e00",
    "0080001ffffffcfff0000001b045ffffffffffffffff003800",
    "0000002ffffffefff8000001f1fffffffffffffffffff01000",
    "00000007fffffffff80000003bffffffffffffffffffd00000",
    "00000003fffffffe880000000fffffffffffffffffffd00000",
    "00000001fffffffb1e0000003fffffffffffffffffffc00000",
    "00000001ffffffff800000001ffffa7e3fffffffffff800000",
    "00000001ffffffff800000001feff07cffffffffffff000000",
    "00000001fffffff800000001fc33f01c7ffffffffff8300000",
    "00000001fffffff000000001f819f31e3ffffffffff0000000",
    "00000001ffffffe000000001f0019ffe3ffffffffde0200000",
    "00000000ffffff8000000001f0089ffe3ffffffffc70400000",
    "00000000ffffffc00000000007c08afffffffffffe30c00000",
    "000000007fffffc000000000ffc002fffffffffffc27800000",
    "000000001fffff0000000001ffc000fffffffffffe08000000",
    "0000000017fffe0000000001fff9e1ffffffffffff08000000",
    "0000000007ffca0000000001fffffffeffffffffff00000000",
    "0000000003fc020000000003fffffdfeffffffffff00000000",
    "0000000005fc03800000000ffffffeff2ffffffffe00000000",
    "0000000000fc00000000000ffffffe7fa07ffffffd00000000",
    "00000000007c00000000001fffffff7ff83ffffff800000000",
    "00000000007c00800000001fffffffbff81ff9ffc000000000",
    "00040000007c20600000001fffffffbff00ff0fe4000000000",
    "00000000003ee0180000001fffffff9fe007e0fe0100000000",
    "000000000007e0000000001fffffffcfc007c0ff0100000000",
    "000000000000fc000000001fffffffcf0007003f8100000000",
    "0000000000003c000000001fffffffec0003801f8080000000",
    "00000000000008000000001ffffffff0000300078040000000",
    "0000000000000c3f8000000fffffffff000300020080000000",
    "00000000000003ffe0000007ffffffff0000801000c0000000",
    "000000000000007ff0000007fffffffe000080100040000000",
    "000000000000007ffe000001f1fffffe000000480c00000000",
    "000000000000007fff000000007ffffc000000281800000000",
    "00000000000000ffff000000007ffff80000001c3c00000000",
    "00000000000000ffff000000007ffff0000000187880000000",
    "00000000000001ffffe00000007fffe00000000c7b06000000",
    "00000000000000fffffc0000003fffc00000000e7b17e00000",
    "00000000000001fffffe0000003fffc0000000060200f88000",
    "00000000000001ffffff8000001fffc00000000100007d0000",
    "00000000000000ffffff8000001fffc0000000007000740800",
    "00000000000000ffffff0000001fffc0000000000200020000",
    "000000000000007ffffe0000000fffc0000000000004000000",
    "000000000000007ffffe0000001fffe100000000000f100000",
    "000000000000003ffffc0000001fffe100000000002e100000",
    "000000000000001ffffc0000001fffc700000000007f180000",
    "000000000000000ffffc0000001fff8e0000000000fff80002",
    "0000000000000007fffc0000001fff060000000001fffc0000",
    "0000000000000007fff80000001ffe0e000000000ffffe0000",
    "0000000000000007fff80000000fff0e000000001fffff0000",
    "0000000000000007ffc00000000fff0c000000001fffff0000",
    "0000000000000007ff800000000ffc00000000001fffff8000",
    "0000000000000007ff8000000007fc00000000001fffff8000",
    "000000000000000fff0000000007fc00000000000fffff8000",
    "000000000000000fff0000000003f800000000000fffff8000",
    "000000000000000ffe0000000003f000000000000fc1ff8000",
    "000000000000000ffc00000000030000000000000c01ff0000",
    "000000000000000ff0000000000000000000000000007e0008",
    "000000000000001ff0000000000000000000000000003e0004",
    "000000000000001f8000000000000000000000000000000006",
    "000000000000001f8000000000000000000000000000080004",
    "000000000000000f8000000000000000000000000000040018",
    "000000000000001f0000000000000000000000000000000030",
    "000000000000001e0000000000000000000000000000000060",
    "000000000000001f0000000000000000000000000000000000",
    "000000000000003e0000000000000000002000000000000000",
    "000000000000003c0000000000000000000000000000000000",
    "000000000000003c0000000000000000000000000000000000",
    "00000000000000140000000000000000000000000000000000",
    "00000000000000000000000000000000000000000000000000",
    "00000000000000000000000000000000000000000000000000"
    ],
  };
  // Market hubs (from data/markets.json) and interconnectors (from markets.js).
  let NODES = {}, LINKS = [];
  const reduce = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const canvas = document.createElement("canvas");
  canvas.className = "gridmap";
  canvas.setAttribute("aria-hidden", "true");
  const base = document.createElement("canvas");
  let ctx, bctx, W = 0, H = 0, dpr = 1, scale = 1, x0 = 0, y0 = 0, active = "DE-LU";
  let land = [], sparks = [], pulses = [], mouse = null, raf = 0, t0 = performance.now();
  const strength = document.body.classList.contains("map-dim") ? 0.55 : 1;

  function decode() {
    land = [];
    MASK.data.forEach((hex, r) => {
      const bits = hex.split("").map((h) => parseInt(h, 16).toString(2).padStart(4, "0")).join("");
      for (let c = 0; c < MASK.cols; c++) if (bits[c] === "1") {
        land.push({ lon: -180 + (c + 0.5) * 360 / MASK.cols, lat: MASK.lat0 - (r + 0.5) * (MASK.lat0 - MASK.lat1) / MASK.rows });
      }
    });
  }

  const px = (lon, lat) => [x0 + (lon + 180) * scale, y0 + (MASK.lat0 - lat) * scale];

  function layout() {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    W = window.innerWidth; H = window.innerHeight;
    [canvas, base].forEach((c) => { c.width = W * dpr; c.height = H * dpr; });
    canvas.style.width = W + "px"; canvas.style.height = H + "px";
    // Cover the viewport: map height fills the screen (at least 2.2 px per degree), centred on Europe.
    // Wide screens: most of the world fits across; narrow screens: zoom on Europe.
    // Wide screens: most of the world across, Europe up and to the right (behind the hero
    // card); narrow screens: zoom on Europe near the top.
    const narrow = W < 760;
    scale = narrow ? Math.max(W / 80, 3.2) : Math.max(W / 300, 2.4);
    const fx = narrow ? 0.5 : 0.7, fy = narrow ? 0.22 : 0.3;
    x0 = W * fx - (10 + 180) * scale;
    y0 = H * fy - (MASK.lat0 - 50) * scale;
    drawBase();
  }

  function drawBase() {
    bctx = base.getContext("2d");
    bctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    bctx.clearRect(0, 0, W, H);
    const r = Math.max(0.9, Math.min(1.9, scale * 0.24));
    const eu = NODES[active] || { lat: 51, lon: 10 };
    for (const p of land) {
      const [x, y] = px(p.lon, p.lat);
      if (x < -4 || x > W + 4 || y < -4 || y > H + 4) continue;
      const d = Math.hypot(p.lon - eu.lon, (p.lat - eu.lat) * 1.3);
      const near = Math.max(0, 1 - d / 24); // Europe glows around the selected market
      bctx.fillStyle = near > 0
        ? `rgba(${Math.round(139 + 106 * near)},${Math.round(152 + 31 * near)},${Math.round(168 - 168 * near)},${(0.22 + 0.45 * near) * strength})`
        : `rgba(139,152,168,${0.3 * strength})`;
      bctx.beginPath(); bctx.arc(x, y, r, 0, Math.PI * 2); bctx.fill();
    }
  }

  function spawn(now) {
    while (sparks.length < 26) {
      const p = land[(Math.random() * land.length) | 0];
      sparks.push({ ...p, born: now + Math.random() * 3000, life: 1200 + Math.random() * 1800 });
    }
    if (LINKS.length && pulses.length < 12 && Math.random() < 0.08) {
      const [a, b] = LINKS[(Math.random() * LINKS.length) | 0];
      const fwd = Math.random() < 0.5;
      pulses.push({ a: fwd ? a : b, b: fwd ? b : a, born: now, dur: 1400 + Math.random() * 1200 });
    }
  }

  function frame(now) {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    ctx.drawImage(base, 0, 0, W, H);
    const r = Math.max(0.9, Math.min(1.9, scale * 0.24));

    // mouse proximity: brighten nearby dots
    if (mouse) {
      for (const p of land) {
        const [x, y] = px(p.lon, p.lat);
        const d = Math.hypot(x - mouse[0], y - mouse[1]);
        if (d < 90) { ctx.fillStyle = `rgba(60,207,180,${0.5 * (1 - d / 90) * strength})`; ctx.beginPath(); ctx.arc(x, y, r * 1.15, 0, Math.PI * 2); ctx.fill(); }
      }
    }
    // sparks
    sparks = sparks.filter((s) => now < s.born + s.life);
    for (const s of sparks) {
      if (now < s.born) continue;
      const k = (now - s.born) / s.life, a = Math.sin(Math.PI * k);
      const [x, y] = px(s.lon, s.lat);
      ctx.fillStyle = `rgba(106,168,255,${0.75 * a * strength})`;
      ctx.beginPath(); ctx.arc(x, y, r * 1.3, 0, Math.PI * 2); ctx.fill();
    }
    // interconnectors, pulses and market nodes (wide screens only: on phones the hero map
    // shows them and the background stays out of the way of the text)
    if (W < 760) { if (!reduce) { spawn(now); raf = requestAnimationFrame(frame); } return; }
    for (const [a, b] of LINKS) {
      const [x1, y1] = px(NODES[a].lon, NODES[a].lat), [x2, y2] = px(NODES[b].lon, NODES[b].lat);
      const hot = a === active || b === active;
      ctx.strokeStyle = `rgba(245,183,0,${(hot ? 0.3 : 0.14) * strength})`;
      ctx.lineWidth = hot ? 1.4 : 1;
      ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
    }
    // current pulses with a short trail
    pulses = pulses.filter((p) => now < p.born + p.dur);
    for (const p of pulses) {
      const k = (now - p.born) / p.dur;
      const [x1, y1] = px(NODES[p.a].lon, NODES[p.a].lat), [x2, y2] = px(NODES[p.b].lon, NODES[p.b].lat);
      for (let i = 0; i < 6; i++) {
        const kk = Math.max(0, k - i * 0.025);
        ctx.fillStyle = `rgba(255,214,102,${(0.9 - i * 0.14) * strength})`;
        ctx.beginPath(); ctx.arc(x1 + (x2 - x1) * kk, y1 + (y2 - y1) * kk, 2.2 - i * 0.3, 0, Math.PI * 2); ctx.fill();
      }
    }
    // market nodes
    const beat = reduce ? 0.5 : (Math.sin((now - t0) / 600) + 1) / 2;
    for (const [zone, n] of Object.entries(NODES)) {
      const [x, y] = px(n.lon, n.lat), hot = zone === active;
      const g = ctx.createRadialGradient(x, y, 0, x, y, hot ? 22 + 8 * beat : 12);
      g.addColorStop(0, `rgba(245,183,0,${(hot ? 0.35 : 0.18) * strength})`);
      g.addColorStop(1, "rgba(245,183,0,0)");
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, hot ? 30 : 14, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = `rgba(255,224,130,${0.7 * strength})`;
      ctx.beginPath(); ctx.arc(x, y, hot ? 2.8 : 2, 0, Math.PI * 2); ctx.fill();
    }
    if (!reduce) { spawn(now); raf = requestAnimationFrame(frame); }
  }

  function loadNodes() {
    fetch("data/markets.json", { cache: "no-cache" }).then((r) => r.json()).then((idx) => {
      NODES = Object.fromEntries(idx.markets.filter((m) => m.available && m.lat != null)
        .map((m) => [m.zone, { name: m.hub, lat: m.lat, lon: m.lon }]));
      LINKS = (window.GP_LINKS || []).filter(([a, b]) => NODES[a] && NODES[b]);
      if (W) drawBase();
      if (reduce && W) frame(performance.now());
    }).catch(() => { /* background only */ });
  }

  function start() {
    decode();
    loadNodes();
    document.body.prepend(canvas);
    ctx = canvas.getContext("2d");
    layout();
    if (reduce) frame(performance.now()); else raf = requestAnimationFrame(frame);
    let to = 0;
    window.addEventListener("resize", () => { clearTimeout(to); to = setTimeout(() => { layout(); if (reduce) frame(performance.now()); }, 120); });
    window.addEventListener("pointermove", (e) => { mouse = [e.clientX, e.clientY]; }, { passive: true });
    window.addEventListener("pointerleave", () => { mouse = null; });
    document.addEventListener("visibilitychange", () => {
      if (reduce) return;
      if (document.hidden) cancelAnimationFrame(raf); else raf = requestAnimationFrame(frame);
    });
  }

  window.GridMap = {
    setMarket(zone) { if (zone !== active) { active = zone; if (W) { drawBase(); if (reduce) frame(performance.now()); } } },
  };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start); else start();
})();
