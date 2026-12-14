# Backtest — DE-LU day-ahead prices

Generated 2026-12-14T20:49:59.361824+00:00 · 60 market days · 1440 hours · mean price 228.5 EUR/MWh

| Model | MAE (EUR/MWh) |
|---|---|
| GridPulse (P50) | **43.98** |
| Naive: same hour yesterday | 54.23 |
| Seasonal naive (weekday-aware) | 68.35 |

- Skill vs best naive: **18.9%** lower error
- RMSE: 72.96 EUR/MWh
- P10–P90 interval coverage: 81.4% (target 80%)

## Decision value (4.0 MWh/day at <= 1.0 MW, paid at actual prices, 60 days)

- Saving vs 08:00-start routine: **15,978 EUR** (27.4%)
- Share of perfect-foresight saving captured: **90.4%** (naive forecast: 79.8%)
