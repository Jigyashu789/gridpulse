# Backtest — HU day-ahead prices

Generated 2026-12-14T21:01:40.299584+00:00 · 59 market days · 1416 hours · mean price 288.3 EUR/MWh

| Model | MAE (EUR/MWh) |
|---|---|
| GridPulse (P50) | **48.40** |
| Naive: same hour yesterday | 60.28 |
| Seasonal naive (weekday-aware) | 63.39 |

- Skill vs best naive: **19.7%** lower error
- RMSE: 81.54 EUR/MWh
- P10–P90 interval coverage: 80.6% (target 80%)

## Decision value (4.0 MWh/day at <= 1.0 MW, paid at actual prices, 59 days)

- Saving vs 08:00-start routine: **15,637 EUR** (23.1%)
- Share of perfect-foresight saving captured: **85.1%** (naive forecast: 78.0%)
