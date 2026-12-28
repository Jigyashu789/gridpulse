# ⚡ GridPulse

[![Open in GitHub Codespaces](https://github.com/codespaces/badge.svg)](https://codespaces.new/Jigyashu789/gridpulse?quickstart=1)

Day-ahead electricity price forecasting for 15 European bidding zones (Germany–Luxembourg,
Netherlands, Belgium, France, Austria, Switzerland, Italy North, Czechia, Poland, Hungary,
Slovenia, Denmark West and East, Sweden South, Norway South-West), with
probabilistic forecasts (P10 / P50 / P90) and a scheduler that moves flexible loads — EV fleet
charging, batch processes, heat-pump buffers — into the cheapest hours and reports the €
and CO₂ saved.

The pipeline runs itself: a scheduled GitHub Actions job pulls live market and weather data
every day after the day-ahead auction, retrains when the model is stale, publishes the
next-day forecast, scores yesterday's forecast against actual prices and raises a drift alert
when live error degrades.

**Live:** [gridpulse-ev.vercel.app](https://gridpulse-ev.vercel.app) (product site) · [/planner](https://gridpulse-ev.vercel.app/planner) (fleet planner + AI assistant) · [/capacity](https://gridpulse-ev.vercel.app/capacity) (grid capacity advisor) · [/dashboard](https://gridpulse-ev.vercel.app/dashboard) (live market dashboard)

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
- **Cost at risk.** Point forecasts hide how wrong a plan can go. Price scenarios replay whole
  days of real forecast errors from the market's backtest, normalised by that day's band,
  z = (actual − P50) / (P90 − P10), and scaled to tomorrow's band, so hours move together like
  real forecast misses; tonight's already-published hours carry no risk. Candidate plans are
  optimised on risk-adjusted prices P50 + λ·(P90 − P50) and evaluated on the scenarios
  (expected cost, 80% range, CVaR of the worst 10%); the user picks lowest expected cost,
  balanced, or protection against spikes. **Calibration:** in a leave-one-day-out check the
  realised cost of a 4 MWh/day plan fell inside the predicted 80% range on 78% (DE-LU), 83%
  (NL), 78% (BE), 85% (AT) and 85% (FR) of held-out days. The scenarios also expose a
  systematic finding: during the autumn-2026 price rise forecasts ran low on average, so even
  the "lowest expected cost" choice hedges slightly.
- **Grid capacity advisor** (`/capacity`). Germany's regulator plans to replace the demand
  charge for business customers (>100 MWh/yr) with a booked capacity price (EUR/kW/yr) and an
  energy rate of 200–350% of normal above the booking (AgNes draft, final rules end of 2026,
  in force from 2029). The advisor replays the fleet over up to 365 real nights and, for each
  candidate booking, re-optimises every night with **tiered grid prices** in the min-cost flow
  (normal rate up to the booking, surcharge above it, up to the physical connection). It does
  the same for today's demand-charge model and reports the cost-minimising booking / peak
  limit against unmanaged charging. Example fleet (10 vehicles, 754 kWh/night, DE-LU, last
  180 nights, example tariffs): book 108 kW instead of the 150 kW unmanaged peak, about
  €13.8k/yr cheaper. Tariff values are editable, as final prices are not yet published.
- **AI assistant** (planner page). Plain-language requests ("Truck 2 leaves at 4", "add two
  vans with 60 kWh arriving at 19", "why are prices high tomorrow?") are turned into **tool
  calls** (add/update/remove vehicle, grid limit, risk preference, market, plan summary,
  price outlook). A stateless serverless proxy (`api/assistant.js`) adds the system prompt and
  tool schema and keeps the key server-side for any OpenAI-compatible model; the tools run in
  the browser against the real optimiser, and the prompt forbids numbers that did not come
  from a tool. Without a configured LLM the same tools are driven by a deterministic parser.
  The price outlook explains the forecast with weather drivers (wind, sun, temperature
  against the last 14 days) and compares it with recent prices.
- **MCP server** (`python -m gridpulse.mcp_server`): `list_markets`, `price_forecast` and
  `plan_fleet` for AI assistants and agents, backed by a Python port of the optimiser that is
  cross-checked against the JavaScript implementation in the test suite.
- **OCPP export**: plans download as OCPP 1.6 `SetChargingProfile` / OCPP 2.0.1
  `SetChargingProfileRequest` payloads (absolute TxProfiles, W per period) for charge-point
  management systems.
- **15 markets** with a shared selector on every page and a live dotted map of Europe (nodes
  coloured by tomorrow's average forecast price, pulses along real interconnectors from the
  cheaper to the more expensive zone); each market has its own weather drivers, national
  holiday calendar, model, backtest and daily forecast.
- **Pilot pricing**: Starter (free dashboard and planner), Depot (€149 per depot per month:
  daily schedule by email and API, risk-averse planning, monthly savings report), Fleet
  (custom: CPMS/OCPP integration, multiple sites and bidding zones).
- **Requests** (fleet pilot, feed/API access, solar quotes) post to a serverless function
  (`api/lead.js`) that validates them, drops bots via a honeypot and delivers each to a
  webhook (`LEAD_WEBHOOK_URL`, e.g. a Slack or Discord channel) and/or as an issue in a
  private repository (`LEADS_GITHUB_REPO` + a fine-grained `LEADS_GITHUB_TOKEN` limited to
  that repo's issues). No customer data is stored in this repository.
- **Legal pages**: `/privacy` and `/legal` read the operator's details from `web/legal.json`
  and say so while they are missing.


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
| Markets | DE-LU, NL, BE, FR, AT, CH, IT-North, CZ, PL, HU, SI, DK1, DK2, SE4, NO2 — exactly the zones whose day-ahead prices are published under CC BY 4.0 (Bundesnetzagentur / SMARD.de). The client records the licence string returned with every price response and the pipeline refuses to publish a zone whose prices are not openly licensed (`data.require_open_license`). Configured in `config/settings.yaml`; each market gets its own `data/<zone>`, `artifacts/<zone>`, `reports/<zone>` and `web/data/<zone>` and is processed independently so one failing source does not block the others |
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

All 15 markets, same model and settings, ~60-day rolling-origin backtests generated on
8 Dec 2026 (`reports/<zone>/backtest.md`):

| Market | Mean price (€/MWh) | MAE | Best naive MAE | Error reduction | P10–P90 coverage | Savings capture (naive) |
|---|---|---|---|---|---|---|
| Germany–Luxembourg | 225 | **42.8** | 55.4 | 23% | 78% | **90%** (79%) |
| Netherlands | 223 | **43.1** | 54.7 | 21% | 73% | **90%** (77%) |
| Belgium | 222 | **40.7** | 47.3 | 14% | 76% | **86%** (83%) |
| Austria | 265 | **35.7** | 41.5 | 14% | 76% | **89%** (82%) |
| France | 207 | **41.7** | 49.4 | 16% | 74% | **85%** (82%) |
| Switzerland | 253 | **21.6** | 26.6 | 19% | 78% | **93%** (89%) |
| Czechia | 243 | **47.3** | 51.0 | 7% | 74% | **82%** (80%) |
| Denmark West | 218 | **45.1** | 56.1 | 20% | 80% | **84%** (80%) |
| Denmark East | 224 | **48.0** | 60.0 | 20% | 78% | **89%** (79%) |
| Hungary | 279 | **41.6** | 52.2 | 20% | 77% | **85%** (77%) |
| Italy North | 253 | **19.8** | 23.8 | 17% | 76% | **90%** (85%) |
| Norway South-West | 190 | **27.3** | 30.0 | 9% | 82% | **80%** (78%) |
| Poland | 231 | **58.3** | 88.3 | 34% | 80% | **75%** (49%) |
| Sweden South | 211 | **47.8** | 61.9 | 23% | 78% | **82%** (70%) |
| Slovenia | 266 | **37.9** | 43.9 | 14% | 75% | **87%** (82%) |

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

`node --test tests/js/*.test.mjs` runs the optimiser, capacity and assistant tests.

Configuration lives in `config/settings.yaml`; any value can be overridden with
`GP_<SECTION>__<KEY>` environment variables (e.g. `GP_MARKET__BIDDING_ZONE`).
The briefing LLM is optional and read from `LLM_API_KEY`.

```bash
curl -X POST localhost:8000/schedule -H 'content-type: application/json' \
  -d '{"energy_mwh": 6, "max_power_mw": 1.5, "start_hour": 18, "end_hour": 24}'
```

Contributions: see [CONTRIBUTING.md](CONTRIBUTING.md) — a preconfigured Codespace gives you
the full toolchain in the browser.

## Repository layout

```
src/gridpulse/
  sources/        Energy-Charts, Open-Meteo weather and CAMS aerosol clients, throttled HTTP session
  features.py     leakage-safe feature builder
  models/         quantile forecaster and naive baselines
  backtest.py     rolling-origin evaluation incl. decision value
  experiments.py  A/B backtests of candidate inputs with bootstrap confidence intervals
  optimize.py     load scheduler, cost and CO₂ accounting
  monitoring.py   live scoring and drift checks
  risk.py         forecast-error scenarios and plan-cost calibration
  fleet.py        Python min-cost-flow fleet optimiser
  mcp_server.py   MCP tools for AI assistants
  briefing.py     fact extraction and optional LLM rewrite
  webexport.py    per-market JSON bundle (forecast, planning horizon, backtest, market)
  pipeline.py     CLI: backfill · ingest · train · forecast · evaluate · backtest · daily
  api/            FastAPI service
web/              product site, planner, capacity advisor, dashboard (Vercel)
  planner-core.js   min-cost flow, tiered grid prices, scenarios/CVaR, OCPP export
  capacity-core.js  year replay under demand-charge and capacity tariffs
  assistant-core.js tool schema, executor and offline command parser
api/lead.js       serverless pilot sign-up handler
api/assistant.js  serverless LLM tool-calling proxy (LLM_API_KEY, LLM_BASE_URL, LLM_MODEL)
app/              Streamlit dashboard for local use
.github/workflows CI and the scheduled data pipeline
```

## Solar + Battery Advisor (depots, installers)

[/solar](https://gridpulse-ev.vercel.app/solar) sizes rooftop PV and a battery for an EV depot.

- **Solar yield**: [PVGIS 5.3](https://joint-research-centre.ec.europa.eu/pvgis_en) (EU Joint
  Research Centre; free, no restrictions on use) hourly output of 1 kWp at the depot's
  location, tilt and orientation (2023), reduced to mean kWh/kWp per month and UTC hour.
  PVGIS does not allow browser calls, so `api/pvgis.js` calls it server-side and the response
  is cached at the edge for 30 days.
- **Aligned with prices**: PVGIS ends in 2023, so each day's yield is scaled by how sunny that
  day was in the market (stored solar radiation, same days as the prices). Sunny days meet
  the low prices they actually had, so solar is not overvalued.
- **Replay** (`web/solar-core.js`): a year hour by hour. Daytime solar serves the building,
  then the battery, then export; during the fleet session solar goes to the vans, the battery
  into the most expensive hours and the grid into the cheapest, within charger power. The
  baseline is the same fleet already charging in its cheapest hours.
- **Sizing**: up to 20 PV/battery combinations, ranked by 20-year NPV (5% discount, 0.5%/yr
  degradation, O&M); results feed an installer-quote request (`/api/lead`, source=solar).
- Example (Berlin, 20 vans × 40 kWh, 150 kWh/day building, DE-LU prices to Dec 2026, default
  costs): 100 kWp without battery pays back in ~7 years; batteries at €450/kWh lengthen the
  payback because the fleet already charges in cheap night hours.

## GridPulse Feed (homes, installers, apps)

The same forecasts as hourly price feeds for devices on dynamic tariffs, rebuilt by every
pipeline run and served as static files (CORS enabled, no key):

| File | Contents |
|---|---|
| `/feed/v1/<zone>.json` | `rates[]`: published day-ahead prices, then the forecast with P10/P90 (`type`: published or forecast), in EUR/kWh; `cheapest_windows[]` (1-4 h); `estimated` when the price source was down |
| `/feed/v1/<zone>.evcc.json` | the same rates as `[{start, end, value}]`, the format evcc's custom tariff forecast reads |
| `/feed/v1/index.json` | all markets and their feed URLs |

Setup snippets for evcc and Home Assistant, a live preview and a savings calculator are on
[/integrations](https://gridpulse-ev.vercel.app/integrations). Code: `src/gridpulse/feed.py`,
`web/integrations-core.js`.

## Experiments

New inputs are added only when an A/B backtest shows they help. `gridpulse experiment`
backtests each market over 270 days with and without the candidate input (same days, same
retraining), and judges the per-day error reduction with a 95% bootstrap interval, overall
and on the days where the input should matter most. Inputs are switched on per market
(`use_aerosol` in `config/settings.yaml`) only where the gain is significant.

- **CAMS aerosols** (`src/gridpulse/sources/air_quality.py`): forecast aerosol optical depth
  and Saharan dust at each market's solar points, plus a "dimmed sunlight" feature
  (forecast irradiance × e^−AOD). Weather models largely ignore dust, so dusty days are
  where day-ahead solar, and therefore price, forecasts miss. Results (270 days, Mar–Dec 2026,
  [full table](reports/experiment_aerosol.md)):
  - **Switzerland: −3.5% MAE (21.2 → 20.5 €/MWh), −8.9% on the dustiest days**; 95% interval
    of the gain 0.43–1.05 €/MWh per day, which survives a Bonferroni correction for testing
    15 markets. Switched on for CH.
  - Elsewhere the overall change is within noise (−0.7% to +1.5%), so the inputs stay off.
    On dusty days the sign is mostly positive in the Alpine and southern markets (FR +5.6%,
    SI +4.2%, AT +3.9%, IT-North +3.1%) and negative around the North Sea (DK1 −4.1%,
    DK2 −3.5%), matching where Saharan dust usually reaches; none of those is significant
    on 27 dusty days. Worth re-testing after the spring dust season adds more events.

## Limitations

- Outages of the price source: forecasts continue from estimated recent prices (same hour
  of the last known week) with a separate model that uses weather, calendar and the weekly
  price level instead of hourly price lags, and are flagged as estimates. In a 50-day replay
  (DE-LU, FR, PL) its error with 3 days of prices missing was 67 vs 51 EUR/MWh on normal days,
  better than the main model on estimated prices (73).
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

- Day-ahead prices: Bundesnetzagentur | SMARD.de, CC BY 4.0, retrieved through the
  [Energy-Charts](https://www.energy-charts.info) API (Fraunhofer ISE). Energy-Charts marks
  prices for other bidding zones as private/internal use only, so they are not included.
- Generation mix: Energy-Charts (Fraunhofer ISE).
- Weather: [Open-Meteo](https://open-meteo.com), CC BY 4.0.
- Aerosols (haze, Saharan dust): Copernicus Atmosphere Monitoring Service (CAMS) global
  forecasts, CC BY 4.0, via the Open-Meteo air-quality API. Generated using Copernicus
  Atmosphere Monitoring Service information; neither the European Commission nor ECMWF is
  responsible for any use made of it.
- Open-Meteo's data is CC BY 4.0, but its free API is for non-commercial use only. This
  deployment is a non-commercial demo; a commercial deployment needs an Open-Meteo API
  subscription or the underlying open data (ECMWF/DWD/CAMS, CC BY 4.0) fetched directly.
- Solar yield: PVGIS © European Union, 2001–2026 (JRC); free, no restrictions on use.
- Code: MIT.
