import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
globalThis.window = {};
createRequire(import.meta.url)("../../web/markets.js");
const { dayLabel } = globalThis.window.GPMarkets;
const now = new Date("2026-12-18T10:00:00Z");

test("forecast day is described relative to today", () => {
  assert.equal(dayLabel("2026-12-19", "Europe/Berlin", now).text, "tomorrow");
  assert.equal(dayLabel("2026-12-18", "Europe/Berlin", now).text, "today");
  assert.equal(dayLabel("2026-12-16", "Europe/Berlin", now).stale, true);
});

test("uses the market's time zone, not UTC", () => {
  const late = new Date("2026-12-18T23:30:00Z"); // already Dec 19 in Berlin
  assert.equal(dayLabel("2026-12-19", "Europe/Berlin", late).text, "today");
});
