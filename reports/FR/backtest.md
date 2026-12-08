# Backtest — FR day-ahead prices

Generated 2026-12-08T07:13:42.740063+00:00 · 59 market days · 1416 hours · mean price 206.9 EUR/MWh

| Model | MAE (EUR/MWh) |
|---|---|
| GridPulse (P50) | **41.70** |
| Naive: same hour yesterday | 49.41 |
| Seasonal naive (weekday-aware) | 54.39 |

- Skill vs best naive: **15.6%** lower error
- RMSE: 57.29 EUR/MWh
- P10–P90 interval coverage: 74.2% (target 80%)

## Decision value (4.0 MWh/day at <= 1.0 MW, paid at actual prices, 59 days)

- Saving vs 08:00-start routine: **13,970 EUR** (28.2%)
- Share of perfect-foresight saving captured: **85.1%** (naive forecast: 81.9%)
