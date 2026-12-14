# Backtest — CZ day-ahead prices

Generated 2026-12-14T20:57:42.646711+00:00 · 60 market days · 1440 hours · mean price 251.0 EUR/MWh

| Model | MAE (EUR/MWh) |
|---|---|
| GridPulse (P50) | **46.11** |
| Naive: same hour yesterday | 50.47 |
| Seasonal naive (weekday-aware) | 60.52 |

- Skill vs best naive: **8.6%** lower error
- RMSE: 71.91 EUR/MWh
- P10–P90 interval coverage: 81.5% (target 80%)

## Decision value (4.0 MWh/day at <= 1.0 MW, paid at actual prices, 60 days)

- Saving vs 08:00-start routine: **15,859 EUR** (24.9%)
- Share of perfect-foresight saving captured: **84.4%** (naive forecast: 82.6%)
