# Backtest — PL day-ahead prices

Generated 2026-12-08T12:32:30.682827+00:00 · 60 market days · 1440 hours · mean price 231.0 EUR/MWh

| Model | MAE (EUR/MWh) |
|---|---|
| GridPulse (P50) | **58.32** |
| Naive: same hour yesterday | 91.38 |
| Seasonal naive (weekday-aware) | 88.28 |

- Skill vs best naive: **33.9%** lower error
- RMSE: 91.02 EUR/MWh
- P10–P90 interval coverage: 79.9% (target 80%)

## Decision value (4.0 MWh/day at <= 1.0 MW, paid at actual prices, 60 days)

- Saving vs 08:00-start routine: **16,088 EUR** (30.2%)
- Share of perfect-foresight saving captured: **75.5%** (naive forecast: 49.4%)
