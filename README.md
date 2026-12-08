# ⚡ GridPulse

Day-ahead electricity price forecasting for the German–Luxembourg bidding zone (DE-LU), with
probabilistic forecasts (P10 / P50 / P90) and a scheduler that moves flexible loads — EV fleet
charging, batch processes, heat-pump buffers — into the cheapest hours and reports the €
and CO₂ saved.

The pipeline runs itself: a scheduled GitHub Actions job pulls live market and weather data
every day after the day-ahead auction, retrains when the model is stale, publishes the
next-day forecast, scores yesterday's forecast against actual prices and raises a drift alert
when live error degrades.

**Live dashboard:** _link added after deployment_

## Why

Since October 2025 the European day-ahead market clears in 15-minute products and prices swing
from negative (sunny, windy middays) to several hundred €/MWh (dark, still evenings). Any
consumer with flexibility — a logistics depot charging vans overnight, a cold store, a plant
running a batch — can cut its energy bill by shifting load, but only if it knows tomorrow's
price curve and how uncertain it is.

## Architecture

```mermaid
flowchart LR
    EC[Energy-Charts API<br/>prices · generation mix] --> ING
    OM[Open-Meteo<br/>weather forecasts] --> ING
    ING[Ingest<br/>throttled · retried · 15 min → hourly] --> ST[(Versioned store<br/>gzipped CSV in git)]
    ST --> FE[Leakage-safe features<br/>lags ≥ 24 h · weather · calendar · holidays]
    FE --> M[Quantile GBMs<br/>P10 / P50 / P90]
    M --> FC[Next-day forecast]
    FC --> OPT[Load optimizer<br/>flexible / contiguous jobs]
    FC --> BR[Briefing<br/>facts → optional LLM]
    FC --> LOG[Forecast log] --> MON[Live scoring + drift alert]
    M --> BT[Rolling-origin backtest]
    OPT & BR & MON & BT --> UI[Streamlit dashboard · FastAPI]
    GA[GitHub Actions cron] -.runs daily.-> ING
```

| Layer | Implementation |
|---|---|
| Data sources | Energy-Charts (Fraunhofer ISE) day-ahead prices and public net generation; Open-Meteo weather forecasts at 10 points weighted by role (wind, solar, demand) |
| Ingestion | Per-endpoint throttling for the API rate limit, `Retry-After` handling, v1/v2 payload parsing, 15-minute → hourly resampling |
| Features | Price lags 24/48/168 h, rolling stats shifted by 24 h, wind power index (v³ capped at rated speed), solar radiation, heating degrees, lagged generation mix, local-time calendar, German public holidays |
| Model | `HistGradientBoostingRegressor` with quantile loss, one model per quantile, quantiles sorted to prevent crossing |
| Evaluation | Rolling-origin backtest with weekly retraining; MAE, RMSE, pinball loss and P10–P90 coverage against naive and weekday-aware seasonal-naive baselines |
| Decision layer | Fractional-knapsack schedule for flexible loads, exhaustive window search for uninterrupted runs; optional risk-averse planning on P90 |
| Monitoring | Every published forecast is logged and scored once actual prices arrive; alert when 7-day live MAE exceeds 1.5 × backtest MAE |
| Briefing | Facts computed deterministically; an LLM (any OpenAI-compatible endpoint) only rephrases them, with a template fallback |
| Serving | Streamlit dashboard and a FastAPI service (`/forecast`, `/schedule`, `/metrics`) |

### Leakage control

The day-ahead auction for day D closes at noon on D-1, so a feature for hour *t* may only use
prices up to *t − 24 h*. Every price feature is lagged by at least 24 hours, generation-mix
features by 48 hours, and weather enters as the forecast that was available at the time
(Open-Meteo historical-forecast archive for training). A unit test perturbs the price at hour
*t* and asserts no feature at *t* changes.

## Results

The weekly backtest writes `reports/backtest.md`; numbers below come from that report.

_Filled in from the first backtest on live data._

The decision metric is **savings capture**: of the saving a perfect-foresight scheduler would
achieve versus an 08:00-start routine, what share does scheduling on the forecast capture when
paid at actual prices.

## Run locally

```bash
pip install -e ".[all,dev]"
gridpulse demo                      # synthetic market, no network needed
gridpulse backfill && gridpulse daily   # live data
gridpulse backtest
streamlit run app/streamlit_app.py
uvicorn gridpulse.api.main:app
pytest
```

Configuration lives in `config/settings.yaml`; any value can be overridden with
`GP_<SECTION>__<KEY>` environment variables (e.g. `GP_MARKET__BIDDING_ZONE`).
The briefing LLM is optional and read from `LLM_API_KEY`.

```bash
curl -X POST localhost:8000/schedule -H 'content-type: application/json' \
  -d '{"energy_mwh": 6, "max_power_mw": 1.5, "start_hour": 18, "end_hour": 24}'
```

## Repository layout

```
src/gridpulse/
  sources/        Energy-Charts and Open-Meteo clients, throttled HTTP session
  features.py     leakage-safe feature builder
  models/         quantile forecaster and naive baselines
  backtest.py     rolling-origin evaluation incl. decision value
  optimize.py     load scheduler, cost and CO₂ accounting
  monitoring.py   live scoring and drift checks
  briefing.py     fact extraction and optional LLM rewrite
  pipeline.py     CLI: backfill · ingest · train · forecast · evaluate · backtest · daily
  api/            FastAPI service
app/              Streamlit dashboard
.github/workflows CI and the scheduled data pipeline
```

## Limitations

- Carbon intensity for the scheduler uses yesterday's same-hour value as a proxy; a dedicated
  intensity forecast would be more accurate.
- Emission factors are production-based (no imports/exports accounting).
- Prices are modelled hourly; the market clears in 15-minute products.
- P10–P90 intervals from separate quantile models tend to be too narrow; conformal
  calibration on backtest residuals is the next step.

## Data and licences

- Prices and generation: [Energy-Charts](https://www.energy-charts.info), Fraunhofer ISE,
  CC BY 4.0.
- Weather: [Open-Meteo](https://open-meteo.com), CC BY 4.0.
- Code: MIT.
