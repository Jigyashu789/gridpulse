# Backtest — BE day-ahead prices

Generated 2026-12-08T06:37:50.031529+00:00 · 60 market days · 1440 hours · mean price 222.3 EUR/MWh

| Model | MAE (EUR/MWh) |
|---|---|
| GridPulse (P50) | **40.66** |
| Naive: same hour yesterday | 47.33 |
| Seasonal naive (weekday-aware) | 54.93 |

- Skill vs best naive: **14.1%** lower error
- RMSE: 60.38 EUR/MWh
- P10–P90 interval coverage: 76.1% (target 80%)

## Decision value (4.0 MWh/day at <= 1.0 MW, paid at actual prices, 60 days)

- Saving vs 08:00-start routine: **14,343 EUR** (25.7%)
- Share of perfect-foresight saving captured: **85.8%** (naive forecast: 83.4%)
