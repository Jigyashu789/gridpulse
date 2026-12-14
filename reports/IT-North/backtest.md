# Backtest — IT-North day-ahead prices

Generated 2026-12-14T21:02:56.575231+00:00 · 60 market days · 1440 hours · mean price 253.6 EUR/MWh

| Model | MAE (EUR/MWh) |
|---|---|
| GridPulse (P50) | **19.72** |
| Naive: same hour yesterday | 23.91 |
| Seasonal naive (weekday-aware) | 25.01 |

- Skill vs best naive: **17.5%** lower error
- RMSE: 26.85 EUR/MWh
- P10–P90 interval coverage: 79.0% (target 80%)

## Decision value (4.0 MWh/day at <= 1.0 MW, paid at actual prices, 60 days)

- Saving vs 08:00-start routine: **11,073 EUR** (17.7%)
- Share of perfect-foresight saving captured: **89.9%** (naive forecast: 83.0%)
