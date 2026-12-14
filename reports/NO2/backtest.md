# Backtest — NO2 day-ahead prices

Generated 2026-12-14T21:04:12.728988+00:00 · 60 market days · 1440 hours · mean price 195.8 EUR/MWh

| Model | MAE (EUR/MWh) |
|---|---|
| GridPulse (P50) | **27.43** |
| Naive: same hour yesterday | 28.93 |
| Seasonal naive (weekday-aware) | 36.79 |

- Skill vs best naive: **5.2%** lower error
- RMSE: 41.28 EUR/MWh
- P10–P90 interval coverage: 82.8% (target 80%)

## Decision value (4.0 MWh/day at <= 1.0 MW, paid at actual prices, 60 days)

- Saving vs 08:00-start routine: **8,618 EUR** (17.3%)
- Share of perfect-foresight saving captured: **85.6%** (naive forecast: 83.7%)
