# Backtest — SI day-ahead prices

Generated 2026-12-21T12:14:04.625794+00:00 · 60 market days · 1440 hours · mean price 267.3 EUR/MWh

| Model | MAE (EUR/MWh) |
|---|---|
| GridPulse (P50) | **42.46** |
| Naive: same hour yesterday | 46.60 |
| Seasonal naive (weekday-aware) | 51.95 |

- Skill vs best naive: **8.9%** lower error
- RMSE: 67.60 EUR/MWh
- P10–P90 interval coverage: 78.8% (target 80%)

## Decision value (4.0 MWh/day at <= 1.0 MW, paid at actual prices, 60 days)

- Saving vs 08:00-start routine: **14,784 EUR** (22.3%)
- Share of perfect-foresight saving captured: **88.8%** (naive forecast: 85.2%)
