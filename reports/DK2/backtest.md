# Backtest — DK2 day-ahead prices

Generated 2026-12-21T12:03:07.397115+00:00 · 60 market days · 1440 hours · mean price 227.1 EUR/MWh

| Model | MAE (EUR/MWh) |
|---|---|
| GridPulse (P50) | **47.73** |
| Naive: same hour yesterday | 57.86 |
| Seasonal naive (weekday-aware) | 71.95 |

- Skill vs best naive: **17.5%** lower error
- RMSE: 76.22 EUR/MWh
- P10–P90 interval coverage: 85.2% (target 80%)

## Decision value (4.0 MWh/day at <= 1.0 MW, paid at actual prices, 60 days)

- Saving vs 08:00-start routine: **16,996 EUR** (28.8%)
- Share of perfect-foresight saving captured: **86.4%** (naive forecast: 81.9%)
