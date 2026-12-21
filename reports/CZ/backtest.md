# Backtest — CZ day-ahead prices

Generated 2026-12-21T11:59:18.366238+00:00 · 60 market days · 1440 hours · mean price 249.5 EUR/MWh

| Model | MAE (EUR/MWh) |
|---|---|
| GridPulse (P50) | **46.76** |
| Naive: same hour yesterday | 50.98 |
| Seasonal naive (weekday-aware) | 61.34 |

- Skill vs best naive: **8.3%** lower error
- RMSE: 72.80 EUR/MWh
- P10–P90 interval coverage: 80.7% (target 80%)

## Decision value (4.0 MWh/day at <= 1.0 MW, paid at actual prices, 60 days)

- Saving vs 08:00-start routine: **16,366 EUR** (25.7%)
- Share of perfect-foresight saving captured: **86.6%** (naive forecast: 85.2%)
