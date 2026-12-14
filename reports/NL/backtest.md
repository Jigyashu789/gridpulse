# Backtest — NL day-ahead prices

Generated 2026-12-14T20:51:16.974929+00:00 · 59 market days · 1416 hours · mean price 226.0 EUR/MWh

| Model | MAE (EUR/MWh) |
|---|---|
| GridPulse (P50) | **42.36** |
| Naive: same hour yesterday | 53.03 |
| Seasonal naive (weekday-aware) | 65.75 |

- Skill vs best naive: **20.1%** lower error
- RMSE: 69.96 EUR/MWh
- P10–P90 interval coverage: 78.9% (target 80%)

## Decision value (4.0 MWh/day at <= 1.0 MW, paid at actual prices, 59 days)

- Saving vs 08:00-start routine: **15,177 EUR** (26.9%)
- Share of perfect-foresight saving captured: **87.6%** (naive forecast: 77.7%)
