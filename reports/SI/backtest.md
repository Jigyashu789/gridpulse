# Backtest — SI day-ahead prices

Generated 2026-12-28T13:19:27.768436+00:00 · 60 market days · 1440 hours · mean price 253.7 EUR/MWh

| Model | MAE (EUR/MWh) |
|---|---|
| GridPulse (P50) | **42.51** |
| Naive: same hour yesterday | 45.86 |
| Seasonal naive (weekday-aware) | 54.83 |

- Skill vs best naive: **7.3%** lower error
- RMSE: 67.21 EUR/MWh
- P10–P90 interval coverage: 77.4% (target 80%)

## Decision value (4.0 MWh/day at <= 1.0 MW, paid at actual prices, 60 days)

- Saving vs 08:00-start routine: **15,052 EUR** (23.6%)
- Share of perfect-foresight saving captured: **89.7%** (naive forecast: 86.9%)
