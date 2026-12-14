# Backtest — CH day-ahead prices

Generated 2026-12-14T20:56:26.837681+00:00 · 60 market days · 1440 hours · mean price 255.4 EUR/MWh

| Model | MAE (EUR/MWh) |
|---|---|
| GridPulse (P50) | **22.57** |
| Naive: same hour yesterday | 26.46 |
| Seasonal naive (weekday-aware) | 29.49 |

- Skill vs best naive: **14.7%** lower error
- RMSE: 36.23 EUR/MWh
- P10–P90 interval coverage: 79.0% (target 80%)

## Decision value (4.0 MWh/day at <= 1.0 MW, paid at actual prices, 60 days)

- Saving vs 08:00-start routine: **11,759 EUR** (18.4%)
- Share of perfect-foresight saving captured: **93.4%** (naive forecast: 89.1%)
