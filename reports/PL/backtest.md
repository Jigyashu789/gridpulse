# Backtest — PL day-ahead prices

Generated 2026-12-21T12:10:25.377253+00:00 · 60 market days · 1440 hours · mean price 237.2 EUR/MWh

| Model | MAE (EUR/MWh) |
|---|---|
| GridPulse (P50) | **63.01** |
| Naive: same hour yesterday | 94.86 |
| Seasonal naive (weekday-aware) | 98.33 |

- Skill vs best naive: **33.6%** lower error
- RMSE: 95.15 EUR/MWh
- P10–P90 interval coverage: 84.5% (target 80%)

## Decision value (4.0 MWh/day at <= 1.0 MW, paid at actual prices, 60 days)

- Saving vs 08:00-start routine: **17,459 EUR** (31.7%)
- Share of perfect-foresight saving captured: **78.9%** (naive forecast: 47.3%)
