# Backtest — SE4 day-ahead prices

Generated 2026-12-08T12:48:14.846334+00:00 · 60 market days · 1440 hours · mean price 211.3 EUR/MWh

| Model | MAE (EUR/MWh) |
|---|---|
| GridPulse (P50) | **47.79** |
| Naive: same hour yesterday | 61.91 |
| Seasonal naive (weekday-aware) | 74.51 |

- Skill vs best naive: **22.8%** lower error
- RMSE: 65.27 EUR/MWh
- P10–P90 interval coverage: 78.2% (target 80%)

## Decision value (4.0 MWh/day at <= 1.0 MW, paid at actual prices, 60 days)

- Saving vs 08:00-start routine: **15,641 EUR** (29.1%)
- Share of perfect-foresight saving captured: **82.1%** (naive forecast: 69.8%)
