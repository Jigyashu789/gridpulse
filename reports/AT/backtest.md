# Backtest — AT day-ahead prices

Generated 2026-12-08T06:53:23.655721+00:00 · 60 market days · 1440 hours · mean price 264.8 EUR/MWh

| Model | MAE (EUR/MWh) |
|---|---|
| GridPulse (P50) | **35.69** |
| Naive: same hour yesterday | 41.45 |
| Seasonal naive (weekday-aware) | 42.93 |

- Skill vs best naive: **13.9%** lower error
- RMSE: 62.30 EUR/MWh
- P10–P90 interval coverage: 76.2% (target 80%)

## Decision value (4.0 MWh/day at <= 1.0 MW, paid at actual prices, 60 days)

- Saving vs 08:00-start routine: **14,040 EUR** (21.4%)
- Share of perfect-foresight saving captured: **89.0%** (naive forecast: 82.5%)
