# Backtest — FR day-ahead prices

Generated 2026-12-28T13:08:00.451738+00:00 · 59 market days · 1416 hours · mean price 200.9 EUR/MWh

| Model | MAE (EUR/MWh) |
|---|---|
| GridPulse (P50) | **41.40** |
| Naive: same hour yesterday | 44.76 |
| Seasonal naive (weekday-aware) | 54.44 |

- Skill vs best naive: **7.5%** lower error
- RMSE: 56.09 EUR/MWh
- P10–P90 interval coverage: 79.1% (target 80%)

## Decision value (4.0 MWh/day at <= 1.0 MW, paid at actual prices, 59 days)

- Saving vs 08:00-start routine: **13,338 EUR** (26.8%)
- Share of perfect-foresight saving captured: **84.9%** (naive forecast: 82.4%)
