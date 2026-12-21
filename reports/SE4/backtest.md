# Backtest — SE4 day-ahead prices

Generated 2026-12-21T12:12:16.377620+00:00 · 60 market days · 1440 hours · mean price 215.7 EUR/MWh

| Model | MAE (EUR/MWh) |
|---|---|
| GridPulse (P50) | **45.86** |
| Naive: same hour yesterday | 57.67 |
| Seasonal naive (weekday-aware) | 71.67 |

- Skill vs best naive: **20.5%** lower error
- RMSE: 63.47 EUR/MWh
- P10–P90 interval coverage: 82.8% (target 80%)

## Decision value (4.0 MWh/day at <= 1.0 MW, paid at actual prices, 60 days)

- Saving vs 08:00-start routine: **15,787 EUR** (28.3%)
- Share of perfect-foresight saving captured: **83.3%** (naive forecast: 79.6%)
