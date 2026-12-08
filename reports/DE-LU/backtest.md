# Backtest — DE-LU day-ahead prices

Generated 2026-12-08T05:36:13.612691+00:00 · 60 market days · 1440 hours · mean price 225.3 EUR/MWh

| Model | MAE (EUR/MWh) |
|---|---|
| GridPulse (P50) | **42.81** |
| Naive: same hour yesterday | 55.38 |
| Seasonal naive (weekday-aware) | 65.76 |

- Skill vs best naive: **22.7%** lower error
- RMSE: 71.82 EUR/MWh
- P10–P90 interval coverage: 78.3% (target 80%)

## Decision value (4.0 MWh/day at <= 1.0 MW, paid at actual prices, 60 days)

- Saving vs 08:00-start routine: **15,575 EUR** (27.6%)
- Share of perfect-foresight saving captured: **90.4%** (naive forecast: 79.5%)
