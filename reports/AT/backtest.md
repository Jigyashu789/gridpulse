# Backtest — AT day-ahead prices

Generated 2026-12-14T20:53:50.582211+00:00 · 60 market days · 1440 hours · mean price 270.8 EUR/MWh

| Model | MAE (EUR/MWh) |
|---|---|
| GridPulse (P50) | **38.16** |
| Naive: same hour yesterday | 44.16 |
| Seasonal naive (weekday-aware) | 49.13 |

- Skill vs best naive: **13.6%** lower error
- RMSE: 64.57 EUR/MWh
- P10–P90 interval coverage: 81.5% (target 80%)

## Decision value (4.0 MWh/day at <= 1.0 MW, paid at actual prices, 60 days)

- Saving vs 08:00-start routine: **14,897 EUR** (22.1%)
- Share of perfect-foresight saving captured: **89.2%** (naive forecast: 83.0%)
