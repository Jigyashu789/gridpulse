# Backtest — NO2 day-ahead prices

Generated 2026-12-21T12:08:34.783894+00:00 · 60 market days · 1440 hours · mean price 196.8 EUR/MWh

| Model | MAE (EUR/MWh) |
|---|---|
| GridPulse (P50) | **27.58** |
| Naive: same hour yesterday | 28.94 |
| Seasonal naive (weekday-aware) | 36.31 |

- Skill vs best naive: **4.7%** lower error
- RMSE: 41.50 EUR/MWh
- P10–P90 interval coverage: 82.4% (target 80%)

## Decision value (4.0 MWh/day at <= 1.0 MW, paid at actual prices, 60 days)

- Saving vs 08:00-start routine: **8,988 EUR** (17.9%)
- Share of perfect-foresight saving captured: **86.1%** (naive forecast: 85.2%)
