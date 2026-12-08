# Backtest — DK2 day-ahead prices

Generated 2026-12-08T11:29:16.568858+00:00 · 60 market days · 1440 hours · mean price 223.7 EUR/MWh

| Model | MAE (EUR/MWh) |
|---|---|
| GridPulse (P50) | **48.02** |
| Naive: same hour yesterday | 59.96 |
| Seasonal naive (weekday-aware) | 71.66 |

- Skill vs best naive: **19.9%** lower error
- RMSE: 74.22 EUR/MWh
- P10–P90 interval coverage: 77.8% (target 80%)

## Decision value (4.0 MWh/day at <= 1.0 MW, paid at actual prices, 60 days)

- Saving vs 08:00-start routine: **16,531 EUR** (29.1%)
- Share of perfect-foresight saving captured: **88.5%** (naive forecast: 79.4%)
