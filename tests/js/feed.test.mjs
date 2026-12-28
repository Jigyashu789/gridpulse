import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
const F = createRequire(import.meta.url)("../../web/integrations-core.js");

const t0 = Date.parse("2026-12-28T10:00:00Z");
const rates = [0.10, 0.08, 0.02, 0.01, 0.03, 0.12, 0.09].map((v, i) => ({
  start: new Date(t0 + i * 3600e3).toISOString(), end: new Date(t0 + (i + 1) * 3600e3).toISOString(),
  value: v, type: i < 4 ? "published" : "forecast" }));

test("current rate and cheapest block from now", () => {
  const now = new Date(t0 + 30 * 60e3);
  assert.equal(F.currentRate(rates, now).value, 0.10);
  const b = F.cheapestFrom(rates, 2, now);
  assert.equal(b.start, rates[2].start);
  assert.ok(Math.abs(b.avg - 0.015) < 1e-12);
  assert.equal(b.includesForecast, false);
  const b3 = F.cheapestFrom(rates, 3, now);
  assert.equal(b3.start, rates[2].start);
  assert.equal(b3.includesForecast, true);
});

test("past hours are never recommended", () => {
  const later = new Date(t0 + 4.5 * 3600e3);
  assert.equal(F.cheapestFrom(rates, 1, later).start, rates[4].start);
});

test("blocks must be consecutive hours", () => {
  const gap = [rates[0], rates[1], rates[3], rates[4]];
  const b = F.cheapestFrom(gap, 2, new Date(t0));
  assert.equal(b.start, rates[3].start);
});

test("saving vs charging now", () => {
  const r = F.savingVsNow(rates, 22, 11, new Date(t0));
  assert.equal(r.hours, 2);
  assert.ok(Math.abs(r.saving - (0.09 - 0.015) * 22) < 1e-9);
});

test("snippets point at the market's feed", () => {
  const s = F.snippets("NL", "https://x.test");
  assert.match(s.evcc, /uri: https:\/\/x\.test\/feed\/v1\/NL\.evcc\.json/);
  assert.match(s.ha, /resource: https:\/\/x\.test\/feed\/v1\/NL\.json/);
  assert.match(s.evcc, /type: custom/);
});
