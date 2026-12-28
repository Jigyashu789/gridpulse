// Vercel serverless function: receives pilot requests from the landing page and forwards
// them to a webhook (Discord, Slack or any JSON endpoint) set in LEAD_WEBHOOK_URL.
// Nothing is stored here; no secrets are exposed to the browser.

const LIMITS = { name: 100, email: 160, company: 120, vehicles: 10, plan: 20, source: 20, message: 2000 };
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

module.exports = async (req, res) => {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "method not allowed" });
  }
  const b = typeof req.body === "string" ? safeParse(req.body) : req.body || {};
  if (b.website) return res.status(200).json({ ok: true }); // honeypot: silently drop bots

  const lead = {};
  for (const [k, max] of Object.entries(LIMITS)) lead[k] = String(b[k] ?? "").trim().slice(0, max);
  if (!lead.name || !lead.company || !EMAIL.test(lead.email)) {
    return res.status(400).json({ error: "please fill in name, company and a valid email" });
  }

  const hook = process.env.LEAD_WEBHOOK_URL;
  if (!hook) return res.status(503).json({ error: "sign-ups are not open yet" });

  const text = [
    { feed: "New GridPulse Feed / API request", solar: "New GridPulse solar + battery lead" }[lead.source]
      || "New GridPulse pilot request",
    `Name: ${lead.name}`, `Email: ${lead.email}`, `Company: ${lead.company}`,
    `Vehicles: ${lead.vehicles || "-"}`, `Plan: ${lead.plan || "-"}`,
    lead.message ? `Message: ${lead.message}` : null,
  ].filter(Boolean).join("\n");

  try {
    const r = await fetch(hook, {
      method: "POST",
      headers: { "content-type": "application/json" },
      // `content` is read by Discord, `text` by Slack; generic endpoints get the fields too.
      body: JSON.stringify({ content: text.slice(0, 1900), text, lead, received_at: new Date().toISOString() }),
    });
    if (!r.ok) throw new Error(`webhook ${r.status}`);
    return res.status(200).json({ ok: true });
  } catch (err) {
    console.error("lead forward failed", err.message);
    return res.status(502).json({ error: "could not deliver, please try again" });
  }
};

function safeParse(s) { try { return JSON.parse(s); } catch { return {}; } }
