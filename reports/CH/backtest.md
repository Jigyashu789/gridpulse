# Backtest — CH day-ahead prices

Generated 2026-12-28T13:09:08.756487+00:00 · 60 market days · 1440 hours · mean price 239.5 EUR/MWh

| Model | MAE (EUR/MWh) |
|---|---|
| GridPulse (P50) | **24.61** |
| Naive: same hour yesterday | 27.89 |
| Seasonal naive (weekday-aware) | 33.75 |

- Skill vs best naive: **11.8%** lower error
- RMSE: 36.68 EUR/MWh
- P10–P90 interval coverage: 77.6% (target 80%)

## Decision value (4.0 MWh/day at <= 1.0 MW, paid at actual prices, 60 days)

- Saving vs 08:00-start routine: **12,196 EUR** (20.0%)
- Share of perfect-foresight saving captured: **93.2%** (naive forecast: 91.8%)
