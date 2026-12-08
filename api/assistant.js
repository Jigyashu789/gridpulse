// Vercel serverless function: a thin, stateless proxy between the fleet planner page and an
// OpenAI-compatible chat API with tool calling. Tools run in the browser (they edit the
// planner and run the optimiser); this function only adds the system prompt and tool
// schema, validates input and keeps the API key server-side.
//
// Env: LLM_API_KEY (required to enable), LLM_BASE_URL, LLM_MODEL (optional).
const { TOOLS } = require("../web/assistant-core.js");

const BASE = (process.env.LLM_BASE_URL || "https://api.z.ai/api/paas/v4").replace(/\/+$/, "");
const MODEL = process.env.LLM_MODEL || "glm-4.7-flash";
const MAX_MESSAGES = 24, MAX_CHARS = 4000;

const SYSTEM = `You are the GridPulse depot charging assistant. You help a fleet manager plan tonight's EV charging.
Use the tools to change the fleet, grid limit, risk preference or market, and to read the plan or tomorrow's price outlook.
Rules: never invent prices, costs or savings - only report numbers returned by tools, with their units.
After changing anything, call get_plan_summary and report the new expected cost, saving and any vehicle that cannot be fully charged.
Hours are local whole hours 0-23; a departure earlier than the plug-in hour means the next morning.
If a request is ambiguous (e.g. an unknown vehicle name), ask one short question. Answer in at most 4 sentences, in the user's language.`;

function clean(messages) {
  if (!Array.isArray(messages)) return null;
  const out = [];
  for (const m of messages.slice(-MAX_MESSAGES)) {
    if (!m || !["user", "assistant", "tool"].includes(m.role)) return null;
    const msg = { role: m.role, content: typeof m.content === "string" ? m.content.slice(0, MAX_CHARS) : "" };
    if (m.role === "tool") msg.tool_call_id = String(m.tool_call_id || "").slice(0, 100);
    if (m.role === "assistant" && Array.isArray(m.tool_calls)) {
      msg.tool_calls = m.tool_calls.slice(0, 8).map((c) => ({ id: String(c.id).slice(0, 100), type: "function",
        function: { name: String(c.function && c.function.name).slice(0, 64), arguments: String((c.function && c.function.arguments) || "{}").slice(0, MAX_CHARS) } }));
    }
    out.push(msg);
  }
  return out;
}

module.exports = async (req, res) => {
  if (req.method !== "POST") { res.setHeader("Allow", "POST"); return res.status(405).json({ error: "method not allowed" }); }
  const key = process.env.LLM_API_KEY;
  if (!key) return res.status(503).json({ error: "assistant LLM not configured", fallback: true });

  const body = typeof req.body === "string" ? safeParse(req.body) : req.body || {};
  const messages = clean(body.messages);
  if (!messages || !messages.length) return res.status(400).json({ error: "messages required" });
  const state = JSON.stringify(body.state || {}).slice(0, 6000);

  const payload = {
    model: MODEL, temperature: 0.2, max_tokens: 500, tool_choice: "auto",
    tools: TOOLS.map((t) => ({ type: "function", function: t })),
    messages: [{ role: "system", content: SYSTEM }, { role: "system", content: `Current planner state: ${state}` }, ...messages],
  };
  if (/z\.ai|bigmodel/.test(BASE)) payload.thinking = { type: "disabled" };

  try {
    const r = await fetch(`${BASE}/chat/completions`, {
      method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${key}` }, body: JSON.stringify(payload),
    });
    if (!r.ok) {
      console.error("llm error", r.status, (await r.text()).slice(0, 300));
      return res.status(502).json({ error: `LLM request failed (${r.status})`, fallback: true });
    }
    const j = await r.json();
    const msg = (j.choices && j.choices[0] && j.choices[0].message) || {};
    return res.status(200).json({ message: { role: "assistant", content: msg.content || "", tool_calls: msg.tool_calls || [] }, model: MODEL });
  } catch (err) {
    console.error("llm exception", err.message);
    return res.status(502).json({ error: "LLM unreachable", fallback: true });
  }
};

function safeParse(s) { try { return JSON.parse(s); } catch { return {}; } }
