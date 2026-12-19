"""A/B experiments on model inputs: does adding a data source make forecasts better?

Both arms use the identical rolling-origin backtest (same days, same retraining schedule,
same model settings); only the input columns differ. Gains are judged per day with a
bootstrap confidence interval, so one lucky week cannot switch a feature on.
"""

from __future__ import annotations

import json
import logging
from pathlib import Path

import numpy as np
import pandas as pd

from gridpulse.backtest import run_backtest
from gridpulse.features import build_features

logger = logging.getLogger(__name__)


def bootstrap_ci(diff: np.ndarray, n: int = 2000, seed: int = 0) -> tuple[float, float]:
    """95% interval for the mean of per-day differences."""
    diff = diff[~np.isnan(diff)]
    if len(diff) < 5:
        return (float("nan"), float("nan"))
    rng = np.random.default_rng(seed)
    means = rng.choice(diff, size=(n, len(diff)), replace=True).mean(axis=1)
    return (float(np.percentile(means, 2.5)), float(np.percentile(means, 97.5)))


def compare_arms(base: pd.DataFrame, treat: pd.DataFrame, aod: pd.Series, tz: str,
                 dusty_quantile: float = 0.9) -> dict:
    """Compare two backtest prediction frames (columns y, p50, p10, p90) hour by hour.
    `aod` is the hourly aerosol series used to find the dustiest test days."""
    j = pd.DataFrame({"y": base["y"], "base": base["p50"],
                      "treat": treat["p50"].reindex(base.index),
                      "aod": aod.reindex(base.index)}).dropna(subset=["y", "base", "treat"])
    if j.empty:
        return {"status": "no overlapping predictions"}
    local = j.index.tz_convert(tz)
    j["day"] = local.date
    j["daytime"] = (local.hour >= 9) & (local.hour < 17)
    j["err_base"] = (j.y - j.base).abs()
    j["err_treat"] = (j.y - j.treat).abs()

    daily = j.groupby("day").agg(err_base=("err_base", "mean"), err_treat=("err_treat", "mean"))
    day_aod = j[j.daytime].groupby("day")["aod"].mean()
    daily["aod"] = day_aod
    threshold = float(day_aod.quantile(dusty_quantile)) if day_aod.notna().any() else float("nan")
    dusty = daily[daily.aod >= threshold] if not np.isnan(threshold) else daily.iloc[0:0]

    def block(frame: pd.DataFrame) -> dict:
        if frame.empty:
            return {"days": 0}
        mb, mt = float(frame.err_base.mean()), float(frame.err_treat.mean())
        lo, hi = bootstrap_ci((frame.err_base - frame.err_treat).to_numpy())
        return {"days": int(len(frame)), "mae_without": round(mb, 3), "mae_with": round(mt, 3),
                "improvement_pct": round(100 * (mb - mt) / mb, 2) if mb else None,
                "gain_ci95_eur_mwh": [round(lo, 3), round(hi, 3)],
                "significant": bool(lo > 0)}

    day_hours = j[j.daytime]
    daytime = {"hours": int(len(day_hours)),
               "mae_without": round(float(day_hours.err_base.mean()), 3),
               "mae_with": round(float(day_hours.err_treat.mean()), 3)}
    overall = block(daily)
    dusty_block = block(dusty) | {"aod_threshold": round(threshold, 3)}
    worse = overall.get("gain_ci95_eur_mwh", [0, 0])[1] < 0  # clearly hurts
    keep = bool(overall.get("significant")) or (bool(dusty_block.get("significant")) and not worse
                                                and overall.get("improvement_pct", 0) >= 0)
    return {"overall": overall, "dusty_days": dusty_block, "daytime_hours": daytime,
            "aerosol_coverage": round(float(j.aod.notna().mean()), 3),
            "recommendation": "enable" if keep else "keep off"}


def aerosol_experiment(pipe, days: int = 270, retrain_every: int = 14) -> dict:
    """Backtest the market with and without CAMS aerosol inputs and write the comparison to
    reports/<zone>/experiment_aerosol.json."""
    stored = pipe.fetch_aerosol(days=pipe.s.data.backfill_days)
    s, tz = pipe.s, pipe.tz
    aerosol = pipe.store.read("aerosol")
    result: dict = {"bidding_zone": s.market.bidding_zone, "test_days": days,
                    "retrain_every_days": retrain_every, "aerosol_hours_stored": stored,
                    "generated_at": pd.Timestamp.now(tz="UTC").isoformat()}
    if aerosol.empty or "aod" not in aerosol:
        result["status"] = "no aerosol data"
    else:
        arms = {}
        for name, flag in (("without", False), ("with", True)):
            feats = build_features(pipe.hourly_frame(aerosol=flag), tz, s.market.holidays)
            res = run_backtest(feats, days, tz, s.model.train_days, retrain_every,
                               s.model.quantiles, s.model.max_iter, s.model.learning_rate)
            arms[name] = res
            logger.info("%s %s aerosol: MAE %.2f", s.market.bidding_zone, name,
                        res.summary.get("mae_model", float("nan")))
        result |= compare_arms(arms["without"].predictions, arms["with"].predictions,
                               aerosol["aod"], tz)
        result["summary_without"] = arms["without"].summary
        result["summary_with"] = arms["with"].summary
    path = Path(pipe.reports) / "experiment_aerosol.json"
    path.write_text(json.dumps(result, indent=2, default=str))
    return result


def render_aerosol_report(reports_root: Path, zones: list[str]) -> str:
    rows = ["# Experiment: CAMS aerosol (haze and Saharan dust) forecasts as model inputs", "",
            "Same rolling-origin backtest with and without the aerosol inputs. MAE in €/MWh; "
            "'dusty days' are the 10% of test days with the highest daytime aerosol optical "
            "depth. A gain counts as significant when the 95% bootstrap interval of the "
            "per-day error reduction is above zero.", "",
            "| Market | Days | MAE without | MAE with | Change | Dusty-day change | Significant | "
            "Recommendation |", "|---|---|---|---|---|---|---|---|"]
    for zone in zones:
        path = reports_root / zone / "experiment_aerosol.json"
        if not path.exists():
            continue
        r = json.loads(path.read_text())
        o, d = r.get("overall", {}), r.get("dusty_days", {})
        if not o:
            rows.append(f"| {zone} | – | – | – | – | – | – | {r.get('status', 'n/a')} |")
            continue
        sig = ("overall" if o.get("significant")
               else "dusty days" if d.get("significant") else "no")
        rows.append(f"| {zone} | {o['days']} | {o['mae_without']:.2f} | {o['mae_with']:.2f} | "
                    f"{o['improvement_pct']:+.1f}% | {d.get('improvement_pct', 0):+.1f}% | {sig} | "
                    f"{r['recommendation']} |")
    rows += ["", "Aerosol data: Copernicus Atmosphere Monitoring Service (CAMS) global forecasts, "
             "CC BY 4.0, via Open-Meteo. Training uses the CAMS forecast archive, whose first "
             "forecast hours sit close to the analysis, so live gains may be somewhat smaller; "
             "live accuracy monitoring tracks the real effect."]
    return "\n".join(rows) + "\n"
