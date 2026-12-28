# Backtest — CZ day-ahead prices

Generated 2026-12-28T13:10:16.024026+00:00 · 60 market days · 1440 hours · mean price 240.4 EUR/MWh

| Model | MAE (EUR/MWh) |
|---|---|
| GridPulse (P50) | **44.98** |
| Naive: same hour yesterday | 48.99 |
| Seasonal naive (weekday-aware) | 61.79 |

- Skill vs best naive: **8.2%** lower error
- RMSE: 70.97 EUR/MWh
- P10–P90 interval coverage: 83.5% (target 80%)

## Decision value (4.0 MWh/day at <= 1.0 MW, paid at actual prices, 60 days)

- Saving vs 08:00-start routine: **16,304 EUR** (26.3%)
- Share of perfect-foresight saving captured: **86.5%** (naive forecast: 85.0%)
