# Backtest — DE-LU day-ahead prices

Generated 2026-12-28T13:03:24.648341+00:00 · 60 market days · 1440 hours · mean price 220.5 EUR/MWh

| Model | MAE (EUR/MWh) |
|---|---|
| GridPulse (P50) | **39.31** |
| Naive: same hour yesterday | 50.21 |
| Seasonal naive (weekday-aware) | 65.62 |

- Skill vs best naive: **21.7%** lower error
- RMSE: 69.76 EUR/MWh
- P10–P90 interval coverage: 84.4% (target 80%)

## Decision value (4.0 MWh/day at <= 1.0 MW, paid at actual prices, 60 days)

- Saving vs 08:00-start routine: **16,446 EUR** (28.7%)
- Share of perfect-foresight saving captured: **91.7%** (naive forecast: 80.0%)
