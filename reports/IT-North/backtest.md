# Backtest — IT-North day-ahead prices

Generated 2026-12-28T13:14:54.804602+00:00 · 60 market days · 1440 hours · mean price 240.5 EUR/MWh

| Model | MAE (EUR/MWh) |
|---|---|
| GridPulse (P50) | **19.57** |
| Naive: same hour yesterday | 23.32 |
| Seasonal naive (weekday-aware) | 25.28 |

- Skill vs best naive: **16.1%** lower error
- RMSE: 26.62 EUR/MWh
- P10–P90 interval coverage: 78.8% (target 80%)

## Decision value (4.0 MWh/day at <= 1.0 MW, paid at actual prices, 60 days)

- Saving vs 08:00-start routine: **11,453 EUR** (19.0%)
- Share of perfect-foresight saving captured: **90.9%** (naive forecast: 82.4%)
