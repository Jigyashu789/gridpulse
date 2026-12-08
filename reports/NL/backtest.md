# Backtest — NL day-ahead prices

Generated 2026-12-08T06:21:46.624074+00:00 · 59 market days · 1416 hours · mean price 223.2 EUR/MWh

| Model | MAE (EUR/MWh) |
|---|---|
| GridPulse (P50) | **43.11** |
| Naive: same hour yesterday | 54.75 |
| Seasonal naive (weekday-aware) | 63.53 |

- Skill vs best naive: **21.2%** lower error
- RMSE: 71.33 EUR/MWh
- P10–P90 interval coverage: 73.5% (target 80%)

## Decision value (4.0 MWh/day at <= 1.0 MW, paid at actual prices, 59 days)

- Saving vs 08:00-start routine: **15,517 EUR** (28.2%)
- Share of perfect-foresight saving captured: **89.7%** (naive forecast: 77.0%)
