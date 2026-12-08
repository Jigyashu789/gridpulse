# Backtest — SI day-ahead prices

Generated 2026-12-08T13:04:53.758102+00:00 · 60 market days · 1440 hours · mean price 266.1 EUR/MWh

| Model | MAE (EUR/MWh) |
|---|---|
| GridPulse (P50) | **37.87** |
| Naive: same hour yesterday | 43.95 |
| Seasonal naive (weekday-aware) | 45.47 |

- Skill vs best naive: **13.8%** lower error
- RMSE: 62.57 EUR/MWh
- P10–P90 interval coverage: 75.4% (target 80%)

## Decision value (4.0 MWh/day at <= 1.0 MW, paid at actual prices, 60 days)

- Saving vs 08:00-start routine: **13,105 EUR** (20.3%)
- Share of perfect-foresight saving captured: **86.6%** (naive forecast: 81.5%)
