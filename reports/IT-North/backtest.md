# Backtest — IT-North day-ahead prices

Generated 2026-12-21T12:06:45.537005+00:00 · 60 market days · 1440 hours · mean price 249.4 EUR/MWh

| Model | MAE (EUR/MWh) |
|---|---|
| GridPulse (P50) | **19.94** |
| Naive: same hour yesterday | 23.52 |
| Seasonal naive (weekday-aware) | 25.00 |

- Skill vs best naive: **15.2%** lower error
- RMSE: 27.02 EUR/MWh
- P10–P90 interval coverage: 78.6% (target 80%)

## Decision value (4.0 MWh/day at <= 1.0 MW, paid at actual prices, 60 days)

- Saving vs 08:00-start routine: **11,266 EUR** (18.1%)
- Share of perfect-foresight saving captured: **90.1%** (naive forecast: 84.0%)
