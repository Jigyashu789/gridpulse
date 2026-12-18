/* Safety net for when the Chart.js CDN is blocked or down (ad blockers, office proxies).
   Pages keep their numbers, tables and maps; each chart area shows a short note instead
   of the page failing with "Chart is not defined". Loaded right after the CDN script. */
"use strict";
(function () {
  if (window.Chart) return;
  console.warn("Chart.js did not load; charts are replaced by a note.");
  function note(canvas) {
    if (!canvas || !canvas.getContext) return;
    const ctx = canvas.getContext("2d");
    const w = canvas.width = canvas.clientWidth || 300;
    const h = canvas.height = canvas.clientHeight || 150;
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = "#8b98a8";
    ctx.font = "13px system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("Chart unavailable (chart library blocked or offline)", w / 2, h / 2);
  }
  class FallbackChart {
    constructor(canvas, config) {
      this.canvas = canvas; this.config = config || {};
      this.data = this.config.data || { labels: [], datasets: [] };
      this.options = this.config.options || {};
      note(canvas);
    }
    update() { note(this.canvas); }
    resize() { note(this.canvas); }
    destroy() {}
  }
  FallbackChart.defaults = { font: {}, color: "", plugins: {} };
  FallbackChart.register = function () {};
  FallbackChart.isFallback = true;
  window.Chart = FallbackChart;
})();
