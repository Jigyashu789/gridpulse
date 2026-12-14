# Backtest — PL day-ahead prices

Generated 2026-12-14T21:05:29.797292+00:00 · 60 market days · 1440 hours · mean price 237.5 EUR/MWh

| Model | MAE (EUR/MWh) |
|---|---|
| GridPulse (P50) | **61.76** |
| Naive: same hour yesterday | 94.37 |
| Seasonal naive (weekday-aware) | 92.94 |

- Skill vs best naive: **33.6%** lower error
- RMSE: 94.82 EUR/MWh
- P10–P90 interval coverage: 82.4% (target 80%)

## Decision value (4.0 MWh/day at <= 1.0 MW, paid at actual prices, 60 days)

- Saving vs 08:00-start routine: **17,316 EUR** (31.6%)
- Share of perfect-foresight saving captured: **78.6%** (naive forecast: 48.3%)
