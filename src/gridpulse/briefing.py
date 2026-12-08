"""Daily market briefing for an operations team.

The facts (cheapest / most expensive hours, spread, negative-price hours, recommended run
window, expected saving) are computed deterministically. An LLM, if configured, only
rewrites those facts into a short note: it receives numbers, never invents them. Without
an LLM the template text is used, so the briefing always exists.
"""

from __future__ import annotations

import logging
import os

import pandas as pd

from gridpulse.config import LLMSettings

logger = logging.getLogger(__name__)


def briefing_facts(forecast: pd.DataFrame, tz: str, schedule_summary: dict | None = None) -> dict:
    p50 = forecast["p50"]
    local = p50.copy()
    local.index = local.index.tz_convert(tz)
    cheap = local.nsmallest(4).sort_index()
    dear = local.nlargest(3).sort_index()
    facts = {
        "market_day": str(local.index[0].date()),
        "mean_price": round(float(p50.mean()), 1),
        "min_price": round(float(p50.min()), 1),
        "max_price": round(float(p50.max()), 1),
        "spread": round(float(p50.max() - p50.min()), 1),
        "cheapest_hours": [f"{t:%H:%M}" for t in cheap.index],
        "peak_hours": [f"{t:%H:%M}" for t in dear.index],
        "negative_hours": int((p50 < 0).sum()),
        "uncertainty_avg_band": round(float((forecast["p90"] - forecast["p10"]).mean()), 1),
    }
    if schedule_summary:
        facts["example_job_saving_eur"] = schedule_summary.get("saving_eur")
        facts["example_job_saving_pct"] = schedule_summary.get("saving_pct")
    return facts


def template_briefing(f: dict) -> str:
    text = (
        f"Market day {f['market_day']}: average expected price {f['mean_price']} EUR/MWh "
        f"(range {f['min_price']} to {f['max_price']}, spread {f['spread']}). "
        f"Cheapest hours: {', '.join(f['cheapest_hours'])}. "
        f"Most expensive: {', '.join(f['peak_hours'])}. "
    )
    if f["negative_hours"]:
        text += f"{f['negative_hours']} hour(s) are forecast below zero. "
    if f.get("example_job_saving_eur") is not None:
        text += (f"Shifting a 4 MWh flexible load into the cheapest hours saves about "
                 f"{f['example_job_saving_eur']} EUR ({f['example_job_saving_pct']}%) versus "
                 f"an 08:00 start. ")
    text += f"Typical forecast uncertainty: +/-{f['uncertainty_avg_band'] / 2:.0f} EUR/MWh."
    return text


SYSTEM = ("You write two-to-four sentence electricity market notes for a factory operations "
          "team. Use only the numbers given. Mention when to run flexible loads and when to "
          "avoid consumption. No preamble, no advice beyond the facts.")


def llm_briefing(facts: dict, settings: LLMSettings) -> str | None:
    key = os.getenv(settings.api_key_env)
    if not key:
        return None
    try:
        from openai import OpenAI

        client = OpenAI(base_url=settings.base_url, api_key=key, timeout=60)
        extra = {"thinking": {"type": "disabled"}} if settings.disable_thinking else None
        resp = client.chat.completions.create(
            model=settings.model, temperature=settings.temperature,
            max_tokens=settings.max_tokens, extra_body=extra,
            messages=[{"role": "system", "content": SYSTEM},
                      {"role": "user", "content": f"Facts (EUR/MWh, local time): {facts}"}],
        )
        text = (resp.choices[0].message.content or "").strip()
        return text or None
    except Exception as err:  # never let the briefing break the pipeline
        logger.warning("LLM briefing failed: %s", err)
        return None


def make_briefing(forecast: pd.DataFrame, tz: str, settings: LLMSettings,
                  schedule_summary: dict | None = None) -> dict:
    facts = briefing_facts(forecast, tz, schedule_summary)
    text = llm_briefing(facts, settings)
    return {"facts": facts, "text": text or template_briefing(facts),
            "source": "llm" if text else "template"}
