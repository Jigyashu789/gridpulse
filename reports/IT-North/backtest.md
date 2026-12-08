# Backtest — IT-North day-ahead prices

Generated 2026-12-08T12:00:40.580617+00:00 · 60 market days · 1440 hours · mean price 252.9 EUR/MWh

| Model | MAE (EUR/MWh) |
|---|---|
| GridPulse (P50) | **19.83** |
| Naive: same hour yesterday | 23.75 |
| Seasonal naive (weekday-aware) | 24.01 |

- Skill vs best naive: **16.5%** lower error
- RMSE: 27.33 EUR/MWh
- P10–P90 interval coverage: 75.8% (target 80%)

## Decision value (4.0 MWh/day at <= 1.0 MW, paid at actual prices, 60 days)

- Saving vs 08:00-start routine: **10,869 EUR** (17.5%)
- Share of perfect-foresight saving captured: **90.2%** (naive forecast: 85.3%)
