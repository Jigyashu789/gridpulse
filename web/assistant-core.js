/* GridPulse fleet assistant core: the tool schema shared with the LLM, a deterministic
 * command parser used when no LLM is configured, and the tool executor that edits the
 * planner state. The LLM never computes schedules or prices itself — it only calls these
 * tools; the optimiser and the published data stay the source of truth.
 * Works in the browser (window.AssistantCore) and in Node. */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.AssistantCore = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const MARKETS = { "DE-LU": ["germany", "german", "de-lu", "de", "luxembourg"], NL: ["netherlands", "dutch", "holland", "nl"],
    BE: ["belgium", "belgian", "be"], AT: ["austria", "austrian", "at"], FR: ["france", "french", "fr"] };

  const TOOLS = [
    { name: "add_vehicles", description: "Add one or more vehicles with the same profile to the depot fleet.",
      parameters: { type: "object", properties: {
        count: { type: "integer", minimum: 1, maximum: 50 }, name_prefix: { type: "string", description: "e.g. Van, Truck, Bus" },
        arrive: { type: "integer", minimum: 0, maximum: 23, description: "plug-in hour, local time" },
        depart: { type: "integer", minimum: 0, maximum: 23, description: "departure hour; earlier than arrive means next day" },
        kwh: { type: "number", minimum: 0 }, kw: { type: "number", minimum: 0.5 } }, required: ["count"] } },
    { name: "update_vehicle", description: "Change a vehicle's plug-in hour, departure hour, energy need or charger power.",
      parameters: { type: "object", properties: { name: { type: "string" }, arrive: { type: "integer" }, depart: { type: "integer" },
        kwh: { type: "number" }, kw: { type: "number" } }, required: ["name"] } },
    { name: "remove_vehicle", description: "Remove a vehicle from tonight's plan.",
      parameters: { type: "object", properties: { name: { type: "string" } }, required: ["name"] } },
    { name: "set_grid_limit", description: "Set the depot grid-connection limit in kW.",
      parameters: { type: "object", properties: { kw: { type: "number", minimum: 1 } }, required: ["kw"] } },
    { name: "set_risk_preference", description: "How to trade expected cost against protection from price spikes.",
      parameters: { type: "object", properties: { preference: { type: "string", enum: ["expected", "balanced", "protect"] } }, required: ["preference"] } },
    { name: "set_market", description: "Switch the electricity market.",
      parameters: { type: "object", properties: { zone: { type: "string", enum: Object.keys(MARKETS) } }, required: ["zone"] } },
    { name: "get_plan_summary", description: "Get the current optimised plan: costs, saving, peak, per-vehicle schedule, warnings.",
      parameters: { type: "object", properties: {} } },
    { name: "get_price_outlook", description: "Get tomorrow's forecast facts: cheapest and most expensive hours, average, uncertainty and the market briefing.",
      parameters: { type: "object", properties: {} } },
  ];

  const norm = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

  /** Find a vehicle by loose name: "van 3" matches "Van 03", "truck2" matches "Truck 02". */
  function findVehicle(fleet, name) {
    const key = norm(name).replace(/\b0+(\d)/g, "$1");
    const keys = fleet.map((v) => norm(v.name).replace(/\b0+(\d)/g, "$1"));
    let i = keys.indexOf(key);
    if (i < 0) i = keys.indexOf(key.replace(/([a-z])(\d)/g, "$1 $2"));
    if (i < 0) i = keys.findIndex((k) => k.includes(key));
    return i;
  }

  const clampH = (h) => Math.min(23, Math.max(0, Math.round(h)));

  /** Apply one tool call to the state {fleet, grid, risk, market}. Returns {ok, message}. */
  function execute(state, name, args = {}) {
    const fleet = state.fleet;
    switch (name) {
      case "add_vehicles": {
        const n = Math.min(50, Math.max(1, Math.round(args.count || 1)));
        const prefix = (args.name_prefix || "Vehicle").replace(/s$/i, "").replace(/^\w/, (c) => c.toUpperCase());
        const existing = fleet.filter((v) => norm(v.name).startsWith(norm(prefix)))
          .reduce((m, v) => Math.max(m, +(String(v.name).match(/(\d+)\s*$/) || [0, 0])[1]), 0);
        const added = [];
        for (let k = 1; k <= n; k++) {
          const v = { name: `${prefix} ${String(existing + k).padStart(2, "0")}`, arrive: clampH(args.arrive ?? 18),
            depart: clampH(args.depart ?? 6), kwh: Math.max(0, args.kwh ?? 50), kw: Math.max(0.5, args.kw ?? 11) };
          fleet.push(v); added.push(v.name);
        }
        return { ok: true, message: `Added ${added.join(", ")}.` };
      }
      case "update_vehicle": {
        const i = findVehicle(fleet, args.name);
        if (i < 0) return { ok: false, message: `No vehicle called "${args.name}".` };
        const v = fleet[i], changes = [];
        if (args.arrive != null) { v.arrive = clampH(args.arrive); changes.push(`plugs in ${v.arrive}:00`); }
        if (args.depart != null) { v.depart = clampH(args.depart); changes.push(`leaves ${v.depart}:00`); }
        if (args.kwh != null) { v.kwh = Math.max(0, +args.kwh); changes.push(`needs ${v.kwh} kWh`); }
        if (args.kw != null) { v.kw = Math.max(0.5, +args.kw); changes.push(`charger ${v.kw} kW`); }
        return { ok: true, message: changes.length ? `${v.name} now ${changes.join(", ")}.` : `Nothing to change for ${v.name}.` };
      }
      case "remove_vehicle": {
        const i = findVehicle(fleet, args.name);
        if (i < 0) return { ok: false, message: `No vehicle called "${args.name}".` };
        const [v] = fleet.splice(i, 1);
        return { ok: true, message: `Removed ${v.name}.` };
      }
      case "set_grid_limit":
        state.grid = Math.max(1, +args.kw || state.grid);
        return { ok: true, message: `Grid limit set to ${state.grid} kW.` };
      case "set_risk_preference":
        if (!["expected", "balanced", "protect"].includes(args.preference)) return { ok: false, message: "Unknown preference." };
        state.risk = args.preference;
        return { ok: true, message: { expected: "Planning for the lowest expected cost.", balanced: "Planning with a balance of cost and risk.", protect: "Planning to protect against price spikes." }[args.preference] };
      case "set_market":
        if (!MARKETS[args.zone]) return { ok: false, message: "Unknown market." };
        state.market = args.zone;
        return { ok: true, message: `Switched to ${args.zone}.` };
      default:
        return { ok: true, message: "" }; // read-only tools are answered by the page
    }
  }

  /* ------------------------------------------------------------ offline parser */
  const NUM = String.raw`(\d+(?:[.,]\d+)?)`;
  const num = (s) => parseFloat(String(s).replace(",", "."));
  const hourIn = (t, words) => {
    const m = t.match(new RegExp(String.raw`(?:${words})\s*(?:at|by|around|@)?\s*(\d{1,2})(?::(\d{2}))?\s*(am|pm|h)?`));
    if (!m) return null;
    let h = +m[1];
    if (m[3] === "pm" && h < 12) h += 12;
    if (m[3] === "am" && h === 12) h = 0;
    return h;
  };
  const NUMBER_WORDS = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };

  /** Turn a plain-English request into tool calls without an LLM. Returns [{name, args}]. */
  function parse(text, fleet) {
    const t = ` ${String(text).toLowerCase().replace(/(\d)\s*(kwh|kw)\b/g, "$1 $2")} `;
    const calls = [];
    const kwh = t.match(new RegExp(NUM + String.raw`\s*kwh`));
    const kwMatch = t.match(new RegExp(NUM + String.raw`\s*kw\b(?!h)`));
    const arrive = hourIn(t, "arrives?|arriving|plugs? in|plugged in|comes? (?:back|in)|returns?|from");
    const depart = hourIn(t, "leaves?|leaving|departs?|departing|goes? out|until|ready by|out at|to");

    if (/\b(why|explain|outlook|forecast|tomorrow'?s? price|prices? (?:high|low))\b/.test(t)) calls.push({ name: "get_price_outlook", args: {} });

    const grid = t.match(new RegExp(String.raw`(?:grid|connection|limit|capacity)[^0-9]{0,25}` + NUM + String.raw`\s*kw\b(?!h)`));
    if (grid) calls.push({ name: "set_grid_limit", args: { kw: num(grid[1]) } });

    if (/\b(protect|safe|cautious|avoid (?:price )?spikes|risk[- ]averse)\b/.test(t)) calls.push({ name: "set_risk_preference", args: { preference: "protect" } });
    else if (/\bbalanced?\b/.test(t)) calls.push({ name: "set_risk_preference", args: { preference: "balanced" } });
    else if (/\b(cheapest|lowest (?:expected )?cost|expected cost)\b/.test(t)) calls.push({ name: "set_risk_preference", args: { preference: "expected" } });

    for (const [zone, words] of Object.entries(MARKETS)) {
      if (words.some((w) => w.length > 2 && new RegExp(String.raw`\b(?:to|in|for|switch(?: to)?|use)\s+(?:the\s+)?${w}\b`).test(t))) {
        calls.push({ name: "set_market", args: { zone } }); break;
      }
    }

    const add = t.match(/\badd\s+(?:(\d+|one|two|three|four|five|six|seven|eight|nine|ten|an?)\s+)?(?:more\s+|new\s+|extra\s+)?(e-?)?(vans?|trucks?|lorr(?:y|ies)|buses?|bus|cars?|vehicles?)\b/);
    if (add) {
      const c = add[1] ? (NUMBER_WORDS[add[1]] || (/^an?$/.test(add[1]) ? 1 : +add[1])) : 1;
      const prefix = add[3].replace(/lorr(y|ies)/, "truck").replace(/buses/, "bus").replace(/s$/, "");
      const args = { count: c, name_prefix: prefix };
      if (kwh) args.kwh = num(kwh[1]);
      if (kwMatch && !grid) args.kw = num(kwMatch[1]);
      if (arrive != null) args.arrive = arrive;
      if (depart != null) args.depart = depart;
      calls.push({ name: "add_vehicles", args });
      return calls;
    }

    const rem = t.match(/\b(?:remove|delete|drop|cancel|take out)\s+([a-z][a-z-]*\s*\d+)/);
    if (rem) { calls.push({ name: "remove_vehicle", args: { name: rem[1] } }); return calls; }

    // updates: "<vehicle> leaves at 4", "van 3 needs 70 kwh"
    const who = t.match(/\b([a-z][a-z-]*\s*\d+)\b/);
    if (who && findVehicle(fleet, who[1]) >= 0) {
      const args = { name: who[1] };
      if (arrive != null) args.arrive = arrive;
      if (depart != null) args.depart = depart;
      if (kwh) args.kwh = num(kwh[1]);
      if (kwMatch && !grid) args.kw = num(kwMatch[1]);
      if (Object.keys(args).length > 1) calls.push({ name: "update_vehicle", args });
    }
    if (!calls.length && /\b(plan|summary|saving|cost|how much)\b/.test(t)) calls.push({ name: "get_plan_summary", args: {} });
    return calls;
  }

  return { TOOLS, MARKETS, parse, execute, findVehicle };
});
