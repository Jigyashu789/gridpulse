# Backtest — DK2 day-ahead prices

Generated 2026-12-14T21:00:23.999353+00:00 · 60 market days · 1440 hours · mean price 229.2 EUR/MWh

| Model | MAE (EUR/MWh) |
|---|---|
| GridPulse (P50) | **49.87** |
| Naive: same hour yesterday | 58.14 |
| Seasonal naive (weekday-aware) | 72.31 |

- Skill vs best naive: **14.2%** lower error
- RMSE: 77.23 EUR/MWh
- P10–P90 interval coverage: 80.8% (target 80%)

## Decision value (4.0 MWh/day at <= 1.0 MW, paid at actual prices, 60 days)

- Saving vs 08:00-start routine: **16,685 EUR** (28.3%)
- Share of perfect-foresight saving captured: **86.3%** (naive forecast: 80.9%)
