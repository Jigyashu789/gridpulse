// Vercel serverless function: receives requests from the site's forms (fleet pilot, feed/API
// access, solar quotes) and delivers them to
//   - a webhook (Discord, Slack or any JSON endpoint) set in LEAD_WEBHOOK_URL, for a ping, and/or
//   - an issue in a PRIVATE GitHub repository (LEADS_GITHUB_REPO, e.g. owner/gridpulse-leads)
//     using a fine-grained token limited to that repo's issues (LEADS_GITHUB_TOKEN), as a lead log.
// Nothing is stored by this function; no secrets reach the browser.
"use strict";

const LIMITS = { name: 100, email: 160, company: 120, vehicles: 10, plan: 20, source: 20, message: 2000 };
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const TITLES = { feed: "Feed / API request", solar: "Solar + battery lead", pilot: "Fleet pilot request" };

function cleanLead(b) {
  const lead = {};
  for (const [k, max] of Object.entries(LIMITS)) lead[k] = String(b[k] ?? "").trim().slice(0, max);
  if (!TITLES[lead.source]) lead.source = "pilot";
  return lead;
}

function summary(lead) {
  return [
    `New GridPulse ${TITLES[lead.source].toLowerCase()}`,
    `Name: ${lead.name}`, `Email: ${lead.email}`, `Company: ${lead.company}`,
    lead.vehicles ? `Vehicles: ${lead.vehicles}` : null, `Plan: ${lead.plan || "-"}`,
    lead.message ? `Message: ${lead.message}` : null,
  ].filter(Boolean).join("\n");
}

async function toWebhook(url, lead, text, fetchImpl) {
  const r = await fetchImpl(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    // `content` is read by Discord, `text` by Slack; generic endpoints get the fields too.
    body: JSON.stringify({ content: text.slice(0, 1900), text, lead, received_at: new Date().toISOString() }),
  });
  if (!r.ok) throw new Error(`webhook ${r.status}`);
}

async function toGitHub(repo, token, lead, text, fetchImpl) {
  const r = await fetchImpl(`https://api.github.com/repos/${repo}/issues`, {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, accept: "application/vnd.github+json",
      "content-type": "application/json", "user-agent": "gridpulse-lead" },
    body: JSON.stringify({
      title: `${TITLES[lead.source]}: ${lead.company} (${lead.plan || "-"})`.slice(0, 200),
      body: "```\n" + text.replace(/```/g, "'''") + "\n```\nReceived " + new Date().toISOString(),
      labels: ["lead", lead.source, "new"],
    }),
  });
  if (!r.ok) throw new Error(`github ${r.status}`);
}

async function handler(req, res, env = process.env, fetchImpl = fetch) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "method not allowed" });
  }
  const b = typeof req.body === "string" ? safeParse(req.body) : req.body || {};
  if (b.website) return res.status(200).json({ ok: true }); // honeypot: silently drop bots

  const lead = cleanLead(b);
  if (!lead.name || !lead.company || !EMAIL.test(lead.email)) {
    return res.status(400).json({ error: "please fill in name, company and a valid email" });
  }
  const hook = env.LEAD_WEBHOOK_URL;
  const repo = env.LEADS_GITHUB_REPO, token = env.LEADS_GITHUB_TOKEN;
  const targets = [];
  if (hook) targets.push(["webhook", (t) => toWebhook(hook, lead, t, fetchImpl)]);
  if (repo && token && /^[\w.-]+\/[\w.-]+$/.test(repo)) targets.push(["github", (t) => toGitHub(repo, token, lead, t, fetchImpl)]);
  if (!targets.length) return res.status(503).json({ error: "sign-ups are not open yet" });

  const text = summary(lead);
  const results = await Promise.allSettled(targets.map(([, send]) => send(text)));
  results.forEach((r, i) => { if (r.status === "rejected") console.error(`lead ${targets[i][0]} failed`, r.reason.message); });
  if (results.some((r) => r.status === "fulfilled")) return res.status(200).json({ ok: true });
  return res.status(502).json({ error: "could not deliver, please try again" });
}

function safeParse(s) { try { return JSON.parse(s); } catch { return {}; } }

module.exports = (req, res) => handler(req, res);
module.exports.handler = handler;
module.exports.cleanLead = cleanLead;
