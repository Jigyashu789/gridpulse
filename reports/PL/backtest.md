# Backtest — PL day-ahead prices

Generated 2026-12-28T13:17:11.607714+00:00 · 60 market days · 1440 hours · mean price 228.5 EUR/MWh

| Model | MAE (EUR/MWh) |
|---|---|
| GridPulse (P50) | **60.90** |
| Naive: same hour yesterday | 89.74 |
| Seasonal naive (weekday-aware) | 96.20 |

- Skill vs best naive: **32.1%** lower error
- RMSE: 93.08 EUR/MWh
- P10–P90 interval coverage: 84.3% (target 80%)

## Decision value (4.0 MWh/day at <= 1.0 MW, paid at actual prices, 60 days)

- Saving vs 08:00-start routine: **18,153 EUR** (33.0%)
- Share of perfect-foresight saving captured: **80.5%** (naive forecast: 47.4%)
