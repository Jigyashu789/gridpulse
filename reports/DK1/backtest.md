# Backtest — DK1 day-ahead prices

Generated 2026-12-21T12:01:12.969359+00:00 · 60 market days · 1440 hours · mean price 220.9 EUR/MWh

| Model | MAE (EUR/MWh) |
|---|---|
| GridPulse (P50) | **45.43** |
| Naive: same hour yesterday | 52.25 |
| Seasonal naive (weekday-aware) | 66.20 |

- Skill vs best naive: **13.0%** lower error
- RMSE: 76.62 EUR/MWh
- P10–P90 interval coverage: 80.7% (target 80%)

## Decision value (4.0 MWh/day at <= 1.0 MW, paid at actual prices, 60 days)

- Saving vs 08:00-start routine: **15,453 EUR** (27.0%)
- Share of perfect-foresight saving captured: **87.1%** (naive forecast: 82.1%)
