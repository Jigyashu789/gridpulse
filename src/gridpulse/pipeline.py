"""GridPulse pipeline CLI (run by GitHub Actions on a schedule, or locally).

    gridpulse backfill     # first run: ~1 year of prices, generation, archived weather forecasts
    gridpulse ingest       # incremental update + latest weather forecast
    gridpulse train        # fit P10/P50/P90 models on the rolling window
    gridpulse forecast     # forecast the next unpublished market day, log it, write briefing
    gridpulse evaluate     # score past forecasts against actual prices, drift check
    gridpulse backtest     # rolling-origin backtest -> reports/
    gridpulse daily        # ingest -> (re)train if stale -> forecast -> evaluate
    gridpulse demo         # same as daily on synthetic data (no network)
"""

from __future__ import annotations

import argparse
import json
import logging
import re
import sys
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

import pandas as pd

from gridpulse.backtest import run_backtest
from gridpulse.briefing import make_briefing
from gridpulse.config import Settings, load_settings
from gridpulse.features import (
    build_features,
    complete_hourly,
    feature_columns,
    fill_price_gap,
    market_day_index,
    outage_columns,
)
from gridpulse.models.forecaster import PriceForecaster, seasonal_naive
from gridpulse.monitoring import drift_check, live_metrics, score_forecast_log
from gridpulse.optimize import Job, plan
from gridpulse.sources.energy_charts import is_open_license
from gridpulse.storage import TimeSeriesStore

logger = logging.getLogger("gridpulse")


_EC_CLIENT = None


class Pipeline:
    def __init__(self, settings: Settings, store: TimeSeriesStore | None = None,
                 artifacts: Path | None = None, reports: Path | None = None,
                 web_dir: Path | None = None) -> None:
        self.s = settings
        self.store = store or TimeSeriesStore(settings.path(settings.data.dir))
        self.artifacts = artifacts or settings.path(settings.model.dir)
        self.reports = reports or settings.path(settings.data.reports_dir)
        self.web_dir = web_dir or settings.path(settings.data.web_dir)
        self.artifacts.mkdir(parents=True, exist_ok=True)
        self.reports.mkdir(parents=True, exist_ok=True)
        self.tz = settings.market.timezone
        self.source_down = False  # set by the CLI once the price source is known to be down
        self.source_errors: list[BaseException] = []

    # ----------------------------------------------------------------- data
    def _clients(self):
        from gridpulse.sources.energy_charts import EnergyChartsClient
        from gridpulse.sources.open_meteo import OpenMeteoClient

        global _EC_CLIENT
        if _EC_CLIENT is None:  # one client per process so the API throttle spans markets
            _EC_CLIENT = EnergyChartsClient()
        return _EC_CLIENT, OpenMeteoClient(self.s.weather.points)

    def _aerosol_client(self):
        from gridpulse.sources.air_quality import AirQualityClient

        return AirQualityClient(self.s.weather.points)

    def fetch_aerosol(self, days: int | None = None) -> int:
        """CAMS aerosol history (backfill) plus the latest forecast. Optional input: failures
        are logged, never fatal. Returns the number of stored hours."""
        aq = self._aerosol_client()
        have = self.store.read("aerosol")
        days = days or self.s.data.backfill_days
        start = date.today() - timedelta(days=days)
        try:
            if have.empty or have.index.min().date() > start + timedelta(days=7):
                self.store.upsert("aerosol", aq.history(start, date.today() - timedelta(days=1)))
            self.store.upsert("aerosol", aq.forecast(past_days=7, forecast_days=3))
        except Exception as err:
            logger.warning("aerosol fetch failed: %s", err)
        return len(self.store.read("aerosol"))

    def _prices(self, start: date, end: date) -> pd.Series:
        """Fetch day-ahead prices and record the licence they come with. Markets whose
        prices are not openly licensed (CC BY) are refused unless configured otherwise."""
        ec, _ = self._clients()
        zone = self.s.market.bidding_zone
        series = ec.prices(zone, start, end)
        lic = ec.licenses.get(zone)
        path = self.store.dir / "license.json"
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(json.dumps({"bidding_zone": zone, "price_license": lic,
                                    "source": "Energy-Charts (Fraunhofer ISE)",
                                    "checked_at": datetime.now(timezone.utc).isoformat()},
                                   indent=2))
        if self.s.data.require_open_license and not is_open_license(lic):
            raise PermissionError(f"{zone}: price data licence is not CC BY ({lic!r}); "
                                  "not publishing this market")
        return series

    def backfill(self, days: int | None = None) -> None:
        days = days or self.s.data.backfill_days
        ec, om = self._clients()
        end = date.today() + timedelta(days=1)
        start = end - timedelta(days=days)
        self._prices(end - timedelta(days=2), end)  # cheap licence check before the long fetch
        self.store.upsert("prices", self._prices(start, end))
        yesterday = date.today() - timedelta(days=1)
        self.store.upsert("weather", om.historical_forecast(start, yesterday))
        try:
            gen_start = date.today() - timedelta(days=min(days,
                                                         self.s.data.generation_backfill_days))
            self.store.upsert("generation", ec.generation(self.s.market.country, gen_start,
                                                          date.today(), chunk_days=31))
        except Exception as err:  # generation is optional; prices + weather are enough
            logger.warning("generation backfill failed: %s", err)

    def ingest(self) -> None:
        ec, om = self._clients()
        today = date.today()
        prices = self.store.read("prices")
        start = (prices.index.max().date() - timedelta(days=2)) if not prices.empty \
            else today - timedelta(days=self.s.data.backfill_days)
        self.store.upsert("prices", self._prices(start, today + timedelta(days=1)))
        self.store.upsert("weather", om.forecast(past_days=7, forecast_days=3))
        try:
            self.store.upsert("generation", ec.generation(self.s.market.country,
                                                          today - timedelta(days=4), today))
        except Exception as err:
            logger.warning("generation ingest failed: %s", err)
        self.fetch_aerosol()

    def ingest_without_prices(self) -> None:
        """Outage mode: refresh the inputs that do not come from the price source."""
        _, om = self._clients()
        self.store.upsert("weather", om.forecast(past_days=7, forecast_days=3))
        self.fetch_aerosol()

    def degraded_day(self) -> pd.Timestamp:
        """Tomorrow in the market's time zone, or later if prices are already out."""
        tomorrow = pd.Timestamp.now(tz=self.tz).normalize().tz_localize(None) + pd.Timedelta(days=1)
        return max(tomorrow, self.next_market_day())

    def hourly_frame(self, until: pd.Timestamp | None = None,
                     aerosol: bool | None = None) -> pd.DataFrame:
        prices = self.store.read("prices")
        if prices.empty:
            raise RuntimeError("No price data. Run `gridpulse backfill` (or `gridpulse demo`).")
        frame = prices[["price"]]
        use_aerosol = self.s.model.use_aerosol if aerosol is None else aerosol
        for name in ("weather", "generation") + (("aerosol",) if use_aerosol else ()):
            other = self.store.read(name)
            if not other.empty:
                frame = frame.join(other.drop(columns=["price"], errors="ignore"), how="outer")
        return complete_hourly(frame.sort_index(), end=until)

    def next_market_day(self) -> pd.Timestamp:
        """First local day whose prices are not yet published."""
        prices = self.store.read("prices")["price"].dropna()
        last_local = prices.index.max().tz_convert(self.tz)
        last_day = last_local.normalize()
        if last_local.hour < 23:  # partial last day: treat it as unpublished
            return last_day.tz_localize(None)
        return (last_day + pd.Timedelta(days=1)).tz_localize(None)

    # ----------------------------------------------------------------- model
    def train(self) -> PriceForecaster:
        feats = build_features(self.hourly_frame(), self.tz, self.s.market.holidays)
        cutoff = feats.index.max() - pd.Timedelta(days=self.s.model.train_days)
        train = feats[(feats.index >= cutoff) & feats["price"].notna()]
        model = PriceForecaster(self.s.model.quantiles, self.s.model.max_iter,
                                self.s.model.learning_rate)
        model.fit(train[feature_columns(feats)], train["price"])
        bt = self.reports / "backtest.json"
        if bt.exists() and model.card:
            model.card.backtest = json.loads(bt.read_text()).get("summary", {})
        model.save(self.artifacts / "model")
        self.train_outage(train)
        logger.info("trained on %d rows (%s .. %s)", len(train), train.index.min(),
                    train.index.max())
        return model

    def train_outage(self, train: pd.DataFrame | None = None) -> PriceForecaster:
        """Second model used only when recent prices are missing (price source down)."""
        if train is None:
            feats = build_features(self.hourly_frame(), self.tz, self.s.market.holidays)
            cutoff = feats.index.max() - pd.Timedelta(days=self.s.model.train_days)
            train = feats[(feats.index >= cutoff) & feats["price"].notna()]
        model = PriceForecaster(self.s.model.quantiles, self.s.model.max_iter,
                                self.s.model.learning_rate)
        model.fit(train[outage_columns(feature_columns(train))], train["price"])
        model.save(self.artifacts / "model_outage")
        return model

    def model_age_days(self) -> float | None:
        card = self.artifacts / "model" / "model_card.json"
        if not card.exists():
            return None
        trained = datetime.fromisoformat(json.loads(card.read_text())["trained_at"])
        return (datetime.now(timezone.utc) - trained).total_seconds() / 86400

    def inputs_changed(self) -> bool:
        """True when the model was trained on a different set of inputs than the current
        configuration produces (e.g. a data source was switched on), so it must retrain."""
        try:
            model = PriceForecaster.load(self.artifacts / "model")
        except FileNotFoundError:
            return True
        feats = build_features(self.hourly_frame(), self.tz, self.s.market.holidays)
        changed = set(model.features) != set(feature_columns(feats))
        if changed:
            logger.info("%s: model inputs changed, retraining", self.s.market.bidding_zone)
        return changed

    def forecast(self, job: Job | None = None, day: pd.Timestamp | None = None) -> dict:
        model = PriceForecaster.load(self.artifacts / "model")
        day = day if day is not None else self.next_market_day()
        idx = market_day_index(day, self.tz)
        hourly, estimated_hours = fill_price_gap(self.hourly_frame(until=idx[-1]), idx[0])
        if estimated_hours:
            logger.warning("%s: %d hours of prices estimated (source delayed)",
                           self.s.market.bidding_zone, estimated_hours)
        feats = build_features(hourly, self.tz, self.s.market.holidays)
        day_feats = feats.reindex(idx)
        if estimated_hours:  # recent prices are guesses: use the model that does not rely on them
            try:
                model = PriceForecaster.load(self.artifacts / "model_outage")
            except FileNotFoundError:
                model = self.train_outage()
        fc = model.predict(day_feats[feature_columns(feats)])
        fc["naive"] = seasonal_naive(feats).reindex(idx)
        issued = pd.Timestamp.now(tz="UTC").floor("min")

        log = fc.reset_index(names="target_time")
        log.insert(0, "issued_at", issued)
        self.store.append_log("forecast_log", log)

        job = job or Job(energy_mwh=4.0, max_power_mw=1.0)
        carbon = None
        gen = self.store.read("generation")
        if "carbon_intensity" in gen:  # same-hour-yesterday proxy for tomorrow's intensity
            carbon = gen["carbon_intensity"].shift(24, freq="1h").reindex(idx)
        eight = (day + pd.Timedelta(hours=8)).tz_localize(self.tz).tz_convert("UTC")
        result = plan(fc["p50"], job, carbon=carbon, baseline_start=eight)
        briefing = make_briefing(fc, self.tz, self.s.llm, result.summary())
        out = {
            "issued_at": issued.isoformat(),
            "market_day": str(day.date()),
            "bidding_zone": self.s.market.bidding_zone,
            "unit": "EUR/MWh",
            "hours": [
                {"time": t.isoformat(), "p10": round(r.p10, 2), "p50": round(r.p50, 2),
                 "p90": round(r.p90, 2),
                 "naive": None if pd.isna(r.naive) else round(float(r.naive), 2)}
                for t, r in fc.iterrows()
            ],
            "example_schedule": {"job": vars(job) | {"window_start": None, "window_end": None},
                                 **result.summary()},
            "briefing": briefing,
            "model": model.card.trained_at if model.card else None,
            "estimated": None if not estimated_hours else {
                "missing_price_hours": estimated_hours,
                "model": "outage (weather, calendar and weekly price level)",
                "last_published": self.store.read("prices")["price"].dropna().index.max()
                .isoformat(),
            },
        }
        (self.artifacts / "latest_forecast.json").write_text(json.dumps(out, indent=2))
        logger.info("forecast for %s: mean %.1f EUR/MWh", out["market_day"], fc["p50"].mean())
        return out

    def evaluate(self) -> dict:
        log = self.store.read_log("forecast_log")
        actual = self.store.read("prices")["price"]
        if not log.empty:  # score the latest issued forecast per target hour
            log = log.sort_values("issued_at").drop_duplicates("target_time", keep="last")
        scored = score_forecast_log(log, actual)
        live = live_metrics(scored, pd.Timestamp.now(tz="UTC"))
        bt_path = self.reports / "backtest.json"
        bt_mae = json.loads(bt_path.read_text())["summary"].get("mae_model") \
            if bt_path.exists() else None
        out = {"evaluated_at": pd.Timestamp.now(tz="UTC").isoformat(), "live": live,
               "drift": drift_check(live, bt_mae, self.s.monitoring.drift_factor)}
        (self.artifacts / "monitoring.json").write_text(json.dumps(out, indent=2))
        if not scored.empty:
            daily = (scored.assign(day=scored["target_time"].dt.tz_convert(self.tz).dt.date)
                     .groupby("day").agg(mae=("abs_err", "mean"),
                                         mae_naive=("abs_err_naive", "mean"),
                                         coverage=("in_band", "mean")).reset_index())
            daily.to_csv(self.artifacts / "live_accuracy.csv", index=False, float_format="%.3f")
        return out

    def backtest(self) -> dict:
        feats = build_features(self.hourly_frame(), self.tz, self.s.market.holidays)
        b = self.s.backtest
        res = run_backtest(feats, b.days, self.tz, self.s.model.train_days,
                           b.retrain_every_days, self.s.model.quantiles, self.s.model.max_iter,
                           self.s.model.learning_rate)
        payload = {"generated_at": pd.Timestamp.now(tz="UTC").isoformat(),
                   "bidding_zone": self.s.market.bidding_zone, "summary": res.summary}
        (self.reports / "backtest.json").write_text(json.dumps(payload, indent=2))
        res.predictions.round(2).to_csv(self.reports / "backtest_predictions.csv.gz",
                                        compression="gzip")
        if not res.daily_decisions.empty:
            res.daily_decisions.round(2).to_csv(self.reports / "backtest_decisions.csv",
                                                index=False)
        (self.reports / "backtest.md").write_text(render_backtest_md(payload))
        if (self.artifacts / "latest_forecast.json").exists():
            self.export_web()
        return payload

    def experiment(self) -> dict:
        """A/B backtest of the CAMS aerosol inputs (see gridpulse.experiments)."""
        from gridpulse.experiments import aerosol_experiment

        return aerosol_experiment(self)

    def daily(self, ingest: bool = True) -> dict:
        degraded: str | None = None
        if ingest:
            if self.store.read("prices").empty:
                logger.info("%s: no history yet, backfilling", self.s.market.bidding_zone)
                self.backfill()
            if self.source_down:
                degraded = "price source unavailable"
            else:
                try:
                    self.ingest()
                except Exception as err:
                    if not is_source_outage(err):
                        raise
                    degraded = str(err)
                    self.source_errors.append(err)
            if degraded:
                logger.warning("%s: price source down; forecasting from estimated recent "
                               "prices", self.s.market.bidding_zone)
                self.ingest_without_prices()
        age = self.model_age_days()
        if age is None or age > self.s.backtest.retrain_every_days or self.inputs_changed():
            self.train()
        fc = self.forecast(day=self.degraded_day() if degraded else None)
        ev = self.evaluate()
        if not degraded and not (self.reports / "backtest.json").exists():  # first run
            self.backtest()
        self.export_web()
        return {"forecast_day": fc["market_day"], "monitoring": ev, "degraded": degraded}

    def export_web(self, out_dir: Path | None = None) -> Path:
        """Bundle everything the static web dashboard needs into one JSON file."""
        from gridpulse.webexport import build_site_payload

        out = out_dir or self.web_dir
        out.mkdir(parents=True, exist_ok=True)
        payload = build_site_payload(self.store, self.artifacts, self.reports, self.s)
        path = out / "site.json"
        path.write_text(json.dumps(payload, separators=(",", ":"), default=str))
        from gridpulse.webexport import price_history

        hist = price_history(self.store.read("prices"), self.tz,
                             weather=self.store.read("weather"))
        (out / "history.json").write_text(json.dumps(hist, separators=(",", ":")))
        if out_dir is None:
            self.export_feed()
        return path

    def export_feed(self) -> Path | None:
        """GridPulse Feed files for this market (see gridpulse.feed)."""
        from gridpulse.feed import build_feed, write_feed

        fc_path = self.artifacts / "latest_forecast.json"
        if not fc_path.exists():
            return None
        m = self.s.market
        feed = build_feed(self.store.read("prices"), json.loads(fc_path.read_text()), self.tz,
                          m.bidding_zone, m.name, self.s.data.site_url)
        out = self.s.path(self.s.data.feed_dir)
        write_feed(feed, out)
        return out / f"{m.bidding_zone}.json"


def render_backtest_md(p: dict) -> str:
    s = p["summary"]
    if not s.get("days"):
        return "# Backtest\n\nNot enough data yet.\n"
    lines = [
        f"# Backtest — {p['bidding_zone']} day-ahead prices",
        "",
        f"Generated {p['generated_at']} · {s['days']} market days · {s['hours']} hours · "
        f"mean price {s['mean_price']:.1f} EUR/MWh",
        "",
        "| Model | MAE (EUR/MWh) |",
        "|---|---|",
        f"| GridPulse (P50) | **{s['mae_model']:.2f}** |",
        f"| Naive: same hour yesterday | {s['mae_naive24']:.2f} |",
        f"| Seasonal naive (weekday-aware) | {s['mae_snaive']:.2f} |",
        "",
        f"- Skill vs best naive: **{100 * s['skill_vs_best_naive']:.1f}%** lower error",
        f"- RMSE: {s['rmse_model']:.2f} EUR/MWh",
        f"- P10–P90 interval coverage: {100 * s['coverage_p10_p90']:.1f}% (target 80%)",
    ]
    d = s.get("decision")
    if d:
        lines += [
            "",
            f"## Decision value ({d['job']}, paid at actual prices, {d['days']} days)",
            "",
            f"- Saving vs 08:00-start routine: **{d['saving_vs_routine_eur']:,.0f} EUR** "
            f"({d['saving_vs_routine_pct']:.1f}%)",
            f"- Share of perfect-foresight saving captured: "
            f"**{100 * d['savings_capture']:.1f}%**"
            + (f" (naive forecast: {100 * d['savings_capture_naive']:.1f}%)"
               if "savings_capture_naive" in d else ""),
        ]
    return "\n".join(lines) + "\n"


def seed_synthetic(store: TimeSeriesStore, days: int = 240) -> None:
    from gridpulse.synthetic import make_market

    end = pd.Timestamp.now(tz="UTC").floor("D") + pd.Timedelta(days=2)
    m = make_market(days=days, end=str(end.tz_localize(None)))
    published_until = pd.Timestamp.now(tz="Europe/Berlin").normalize() + pd.Timedelta(days=1)
    prices = m["price"][m.index < published_until.tz_convert("UTC")]
    store.upsert("prices", prices.to_frame())
    store.upsert("weather", m.drop(columns=["price", "carbon_intensity"]))
    store.upsert("generation", m[["carbon_intensity"]])


def write_market_index(settings: Settings) -> Path:
    """web/data/markets.json: the markets the site can show, with their latest forecast day."""
    web = settings.path(settings.data.web_dir)
    web.mkdir(parents=True, exist_ok=True)
    items = []
    for zone in settings.zones:
        ms = settings.for_market(zone)
        fc_path = ms.path(ms.model.dir) / "latest_forecast.json"
        fc = json.loads(fc_path.read_text()) if fc_path.exists() else None
        lic_path = ms.path(ms.data.dir) / "license.json"
        lic = json.loads(lic_path.read_text()).get("price_license") if lic_path.exists() else None
        item = {"zone": zone, "name": ms.market.name, "country_name": ms.market.country_name,
                "hub": ms.market.hub, "lat": ms.market.hub_lat, "lon": ms.market.hub_lon,
                "price_license": lic, "timezone": ms.market.timezone,
                "available": (ms.path(ms.data.web_dir) / "site.json").exists(),
                "market_day": fc["market_day"] if fc else None}
        if fc:
            p50 = [h["p50"] for h in fc["hours"]]
            cheapest = fc["hours"][p50.index(min(p50))]["time"]
            item.update(avg_p50=round(sum(p50) / len(p50), 1), min_p50=round(min(p50), 1),
                        max_p50=round(max(p50), 1),
                        cheapest_hour=pd.Timestamp(cheapest).tz_convert(ms.market.timezone)
                        .strftime("%H:%M"))
        items.append(item)
    from gridpulse.feed import write_feed_index

    write_feed_index(settings.path(settings.data.feed_dir),
                     [{"zone": i["zone"], "name": i["name"]} for i in items],
                     settings.data.site_url)
    path = web / "markets.json"
    path.write_text(json.dumps({"default": settings.default_market, "markets": items},
                               indent=2))
    return path


COMMANDS = ["backfill", "ingest", "train", "forecast", "evaluate", "backtest", "daily",
            "experiment", "export", "demo"]


SOURCE_DOWN_AFTER = 2  # consecutive markets failing on a server error before we stop trying


_OUTAGE_TEXT = re.compile(r"\b5\d\d from https?://|timed out|Max retries exceeded|"
                          r"Connection (?:refused|reset|aborted)", re.IGNORECASE)


def is_source_outage(err: BaseException | None) -> bool:
    """True when an error (or its cause chain) is the data provider failing: an HTTP 5xx,
    a timeout or a dropped connection, as opposed to a bug or bad data on our side."""
    seen = 0
    while err is not None and seen < 10:
        if isinstance(err, (TimeoutError, ConnectionError)) or _OUTAGE_TEXT.search(str(err)):
            return True
        err, seen = err.__cause__ or err.__context__, seen + 1
    return False


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__,
                                     formatter_class=argparse.RawTextHelpFormatter)
    parser.add_argument("command", choices=COMMANDS)
    parser.add_argument("--market", default="all",
                        help="bidding zone(s), comma-separated (e.g. DE-LU or DK1,DK2), or 'all'")
    parser.add_argument("--days", type=int, default=None, help="backfill days")
    args = parser.parse_args(argv)
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
    settings = load_settings()

    if args.command == "demo":
        ms = settings.for_market(None if args.market == "all" else args.market)
        root = settings.path("demo")
        store = TimeSeriesStore(root / "data")
        pipe = Pipeline(ms, store, root / "artifacts", root / "reports", root / "web")
        seed_synthetic(store)
        pipe.train()
        result = pipe.daily(ingest=False)
        print(json.dumps(result, indent=2, default=str))
        return 0

    zones = settings.zones if args.market == "all" else [z.strip() for z in args.market.split(",")]
    failures: dict[str, str] = {}
    source_down = 0
    degraded: list[str] = []
    for zone in zones:
        known_down = source_down >= SOURCE_DOWN_AFTER
        if known_down and args.command != "daily":
            failures[zone] = "skipped: data source unavailable"
            continue
        pipe = Pipeline(settings.for_market(zone))
        pipe.source_down = known_down  # daily still forecasts, from estimated prices
        try:
            if args.command == "export":
                result = str(pipe.export_web())
            elif args.command == "backfill":
                result = pipe.backfill(days=args.days)
            else:
                result = getattr(pipe, args.command)()
        except Exception as err:  # one market failing must not stop the others
            logger.exception("%s %s failed", zone, args.command)
            failures[zone] = f"{type(err).__name__}: {err}"
            source_down = source_down + 1 if is_source_outage(err) else 0
            if source_down == SOURCE_DOWN_AFTER:
                logger.error("Data source looks down (%d markets in a row); skipping the rest. "
                             "The next scheduled run will retry.", source_down)
            continue
        if pipe.source_errors:  # daily caught an outage and forecast anyway
            source_down += 1
            if source_down == SOURCE_DOWN_AFTER:
                logger.error("Price source looks down (%d markets in a row); remaining markets "
                             "forecast from estimated prices without calling it.", source_down)
        elif not known_down:
            source_down = 0
        if isinstance(result, dict) and result.get("degraded"):
            degraded.append(zone)
        if isinstance(result, dict):
            print(zone, json.dumps(result, indent=2, default=str)[:3000])
    write_market_index(settings)
    if args.command == "experiment":
        from gridpulse.experiments import render_aerosol_report

        root = settings.path(settings.data.reports_dir)
        (root / "experiment_aerosol.md").write_text(render_aerosol_report(root, zones))
    if degraded:
        print("ESTIMATED (price source down):", ", ".join(degraded))
    if failures:
        print("FAILED:", json.dumps(failures, indent=2))
    return 1 if len(failures) == len(zones) else 0


if __name__ == "__main__":
    sys.exit(main())
