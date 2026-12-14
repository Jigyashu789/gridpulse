# Backtest — SE4 day-ahead prices

Generated 2026-12-14T21:06:47.900624+00:00 · 60 market days · 1440 hours · mean price 215.4 EUR/MWh

| Model | MAE (EUR/MWh) |
|---|---|
| GridPulse (P50) | **48.04** |
| Naive: same hour yesterday | 58.50 |
| Seasonal naive (weekday-aware) | 72.03 |

- Skill vs best naive: **17.9%** lower error
- RMSE: 64.79 EUR/MWh
- P10–P90 interval coverage: 80.6% (target 80%)

## Decision value (4.0 MWh/day at <= 1.0 MW, paid at actual prices, 60 days)

- Saving vs 08:00-start routine: **15,255 EUR** (27.6%)
- Share of perfect-foresight saving captured: **80.5%** (naive forecast: 76.6%)
