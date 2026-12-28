import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
const L = createRequire(import.meta.url)("../../api/lead.js");

function mockRes() {
  const r = { code: 0, body: null, headers: {} };
  r.status = (c) => { r.code = c; return r; };
  r.json = (b) => { r.body = b; return r; };
  r.setHeader = (k, v) => { r.headers[k] = v; };
  return r;
}
const good = { name: "Ana", email: "ana@depot.example", company: "Depot GmbH", plan: "Solar quote", source: "solar", message: "100 kWp" };

test("closed until a destination is configured", async () => {
  const res = mockRes();
  await L.handler({ method: "POST", body: good }, res, {}, async () => { throw new Error("no call"); });
  assert.equal(res.code, 503);
});

test("validates fields and drops bots", async () => {
  const env = { LEAD_WEBHOOK_URL: "https://hook.example" };
  const bad = mockRes();
  await L.handler({ method: "POST", body: { ...good, email: "nope" } }, bad, env, async () => new Response("", { status: 200 }));
  assert.equal(bad.code, 400);
  let called = false;
  const bot = mockRes();
  await L.handler({ method: "POST", body: { ...good, website: "x" } }, bot, env, async () => { called = true; });
  assert.equal(bot.code, 200); assert.equal(called, false);
});

test("files a GitHub issue in the private lead repo", async () => {
  const calls = [];
  const res = mockRes();
  await L.handler({ method: "POST", body: good }, res,
    { LEADS_GITHUB_REPO: "me/gridpulse-leads", LEADS_GITHUB_TOKEN: "t" },
    async (url, init) => { calls.push([url, JSON.parse(init.body)]); return new Response("{}", { status: 201 }); });
  assert.equal(res.code, 200);
  assert.equal(calls[0][0], "https://api.github.com/repos/me/gridpulse-leads/issues");
  assert.match(calls[0][1].title, /^Solar \+ battery lead: Depot GmbH/);
  assert.deepEqual(calls[0][1].labels, ["lead", "solar", "new"]);
});

test("one destination failing still accepts the lead", async () => {
  const res = mockRes();
  await L.handler({ method: "POST", body: good }, res,
    { LEAD_WEBHOOK_URL: "https://hook.example", LEADS_GITHUB_REPO: "me/leads", LEADS_GITHUB_TOKEN: "t" },
    async (url) => new Response(null, { status: url.includes("github") ? 500 : 204 }));
  assert.equal(res.code, 200);
});

test("unknown source falls back to pilot; fields are capped", () => {
  const l = L.cleanLead({ source: "evil", message: "x".repeat(5000) });
  assert.equal(l.source, "pilot"); assert.equal(l.message.length, 2000);
});
