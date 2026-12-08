# ⚡ GridPulse

Day-ahead electricity price forecasting for five European bidding zones (Germany–Luxembourg,
Netherlands, Belgium, Austria, France), with
probabilistic forecasts (P10 / P50 / P90) and a scheduler that moves flexible loads — EV fleet
charging, batch processes, heat-pump buffers — into the cheapest hours and reports the €
and CO₂ saved.

The pipeline runs itself: a scheduled GitHub Actions job pulls live market and weather data
every day after the day-ahead auction, retrains when the model is stale, publishes the
next-day forecast, scores yesterday's forecast against actual prices and raises a drift alert
when live error degrades.

**Live:** [gridpulse-ev.vercel.app](https://gridpulse-ev.vercel.app) (product site) · [/planner](https://gridpulse-ev.vercel.app/planner) (fleet planner) · [/dashboard](https://gridpulse-ev.vercel.app/dashboard) (live market dashboard)

## Product

GridPulse is packaged as a service for **EV fleets and depots**: delivery vans, buses and
service fleets that sit plugged in overnight and today charge the moment they arrive.

- **Landing page** with an ROI calculator that replays the last two weeks of real day-ahead
  prices for the visitor's fleet (vehicles, kWh per night, charger power, plug-in and
  departure times), comparing charge-on-plug-in with the GridPulse schedule. For example,
  20 vans × 60 kWh at 11 kW, parked 18:00–06:00: about 31% lower energy cost on late
  Nov – early Dec 2026 prices.
- **Fleet planner** (`/planner`): enter each vehicle's plug-in time, departure, energy need
  and charger power plus the depot's grid-connection limit. The plan is solved exactly as a
  **min-cost flow** (source → vehicle [kWh needed] → hour [charger kW while plugged in] →
  sink [grid limit, cost = price]) with successive shortest paths, so negative prices are
  handled and the connection is never exceeded. Tonight's hours use the already-published
  day-ahead prices, tomorrow's the forecast (optionally the pessimistic P90). It reports
  per-vehicle schedules, unmet energy when the limit or plug-in window is too tight, the peak
  an unmanaged depot would draw, and the saving against first-come-first-served charging at
  equal delivered energy; the plan exports as CSV. The optimiser is unit-tested in Node
  (`tests/js`).
- **Five markets** with a shared selector on every page; each market has its own weather
  drivers, holiday calendar, model, backtest and daily forecast.
- **Pilot pricing**: Starter (free dashboard and planner), Depot (€149 per depot per month:
  daily schedule by email and API, risk-averse planning, monthly savings report), Fleet
  (custom: CPMS/OCPP integration, multiple sites and bidding zones).
- **Pilot sign-up** posts to a serverless function (`api/lead.js`) that validates the request,
  drops bots via a honeypot and forwards it to a webhook (`LEAD_WEBHOOK_URL`, e.g. a Slack
  or Discord channel). No customer data is stored in the repository.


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
    OPT & BR & MON & BT --> EX[site.json bundle] --> UI[Static dashboard on Vercel]
    FC --> API[FastAPI]
    GA[GitHub Actions cron] -.runs daily, commits data.-> ING
    EX -.git push triggers redeploy.-> UI
```

| Layer | Implementation |
|---|---|
| Data sources | Energy-Charts (Fraunhofer ISE) day-ahead prices and public net generation; Open-Meteo weather forecasts at 7–10 points per market, aggregated by role (wind, solar, demand) |
| Markets | DE-LU, NL, BE, AT, FR, configured in `config/settings.yaml`; each market gets its own `data/<zone>`, `artifacts/<zone>`, `reports/<zone>` and `web/data/<zone>` and is processed independently so one failing source does not block the others |
| Ingestion | Per-endpoint throttling for the API rate limit, `Retry-After` handling, v1/v2 payload parsing, 15-minute → hourly resampling |
| Features | Price lags 24/48/168 h, rolling stats shifted by 24 h, wind power index (v³ capped at rated speed), solar radiation, heating degrees, lagged generation mix, local-time calendar, German public holidays |
| Model | `HistGradientBoostingRegressor` with quantile loss, one model per quantile. Prices are modelled relative to the trailing weekly level and volatility, z = (price − level) / scale, so the trees keep working through regime shifts |
| Uncertainty | Conformalized quantile regression: the P10–P90 band is widened by a finite-sample-corrected quantile of out-of-band errors on the most recent 4 held-out weeks, retrained with the model |
| Evaluation | Rolling-origin backtest with weekly retraining; MAE, RMSE, pinball loss and P10–P90 coverage against naive and weekday-aware seasonal-naive baselines |
| Decision layer | Fractional-knapsack schedule for flexible loads, exhaustive window search for uninterrupted runs; optional risk-averse planning on P90 |
| Monitoring | Every published forecast is logged and scored once actual prices arrive; alert when 7-day live MAE exceeds 1.5 × backtest MAE |
| Briefing | Facts computed deterministically; an LLM (any OpenAI-compatible endpoint) only rephrases them, with a template fallback |
| Serving | Static dashboard on Vercel (Chart.js, scheduler re-implemented client-side) fed by a JSON bundle the pipeline commits; FastAPI service (`/forecast`, `/schedule`, `/metrics`); Streamlit app for local exploration |

### Leakage control

The day-ahead auction for day D closes at noon on D-1, so a feature for hour *t* may only use
prices up to *t − 24 h*. Every price feature is lagged by at least 24 hours, generation-mix
features by 48 hours, and weather enters as the forecast that was available at the time
(Open-Meteo historical-forecast archive for training). A unit test perturbs the price at hour
*t* and asserts no feature at *t* changes.

## Results

Germany–Luxembourg: rolling-origin backtest on real data, 60 market days (1,440 hours) ending 8 Dec 2026,
model retrained weekly on the trailing 365 days. The weekly workflow regenerates
`reports/<zone>/backtest.md` for every market ([DE-LU](reports/DE-LU/backtest.md)).

| | MAE (€/MWh) | RMSE | P10–P90 coverage |
|---|---|---|---|
| Naive: same hour yesterday | 55.4 | – | – |
| Seasonal naive (weekday-aware) | 65.8 | – | – |
| Quantile GBM, raw prices | 50.7 | 83.8 | 43.5% |
| + level/volatility normalization | 42.7 | 71.8 | 53.3% |
| **+ conformal calibration (deployed)** | **42.8** | **71.8** | **78.3%** (target 80%) |

The test window falls in a sharp regime shift: monthly mean prices rose from about 105 €/MWh
in summer 2026 to 237 €/MWh in November and over 300 €/MWh in early December. A tree model
on raw prices cannot predict above the range it has seen, so it lagged the new level and its
intervals collapsed. Normalising by the trailing level and volatility cut the error by 16%,
and conformal calibration restored interval coverage close to nominal without hurting
point accuracy.

All five markets, same model and settings, backtests generated on 8 Dec 2026:

| Market | Mean price (€/MWh) | MAE | Best naive MAE | Error reduction | P10–P90 coverage | Savings capture (naive) |
|---|---|---|---|---|---|---|
| Germany–Luxembourg | 225 | **42.8** | 55.4 | 23% | 78% | **90%** (79%) |
| Netherlands | 223 | **43.1** | 54.7 | 21% | 73% | **90%** (77%) |
| Belgium | 222 | **40.7** | 47.3 | 14% | 76% | **86%** (83%) |
| Austria | 265 | **35.7** | 41.5 | 14% | 76% | **89%** (82%) |
| France | 207 | **41.7** | 49.4 | 16% | 74% | **85%** (82%) |

**Decision value** (4 MWh per day at up to 1 MW, scheduled on the forecast, paid at actual
prices): €15,575 saved over 60 days against an 08:00-start routine (27.6%), capturing
**90.4%** of the perfect-foresight saving. Scheduling on the naive forecast captures 79.5%.

The decision metric is **savings capture**: of the saving a perfect-foresight scheduler would
achieve versus an 08:00-start routine, what share does scheduling on the forecast capture when
paid at actual prices.

## Run locally

```bash
pip install -e ".[all,dev]"
gridpulse demo                      # synthetic market, no network needed
gridpulse daily                     # all markets; new markets backfill automatically
gridpulse daily --market NL         # one market
gridpulse backtest --market all
python -m http.server -d web 8080      # static dashboard (after `gridpulse daily`)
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
  webexport.py    per-market JSON bundle (forecast, planning horizon, backtest, market)
  pipeline.py     CLI: backfill · ingest · train · forecast · evaluate · backtest · daily
  api/            FastAPI service
web/              product site, fleet planner (planner-core.js: min-cost flow) and dashboard, on Vercel
api/lead.js       serverless pilot sign-up handler
app/              Streamlit dashboard for local use
.github/workflows CI and the scheduled data pipeline
```

## Limitations

- Carbon intensity for the scheduler uses yesterday's same-hour value as a proxy; a dedicated
  intensity forecast would be more accurate.
- Emission factors are production-based (no imports/exports accounting).
- Prices are modelled hourly; the market clears in 15-minute products. The fleet planner
  also works in whole hours.
- Holiday calendars cover nationwide holidays only (no regional ones).
- Conformal calibration assumes the recent four weeks are representative; coverage can dip
  right after an abrupt shift until the calibration window catches up.
- Point accuracy is bounded by the weather forecast and by fuel-price shocks the model only
  sees through lagged prices; gas and CO₂ futures would be the next features to add.

## Data and licences

- Prices and generation: [Energy-Charts](https://www.energy-charts.info), Fraunhofer ISE,
  CC BY 4.0.
- Weather: [Open-Meteo](https://open-meteo.com), CC BY 4.0.
- Code: MIT.
