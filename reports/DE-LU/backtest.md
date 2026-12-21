# Backtest — DE-LU day-ahead prices

Generated 2026-12-21T11:48:18.894773+00:00 · 60 market days · 1440 hours · mean price 225.9 EUR/MWh

| Model | MAE (EUR/MWh) |
|---|---|
| GridPulse (P50) | **41.51** |
| Naive: same hour yesterday | 53.54 |
| Seasonal naive (weekday-aware) | 66.98 |

- Skill vs best naive: **22.5%** lower error
- RMSE: 71.73 EUR/MWh
- P10–P90 interval coverage: 82.5% (target 80%)

## Decision value (4.0 MWh/day at <= 1.0 MW, paid at actual prices, 60 days)

- Saving vs 08:00-start routine: **16,431 EUR** (28.3%)
- Share of perfect-foresight saving captured: **92.2%** (naive forecast: 81.5%)
