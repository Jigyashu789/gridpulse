# Backtest — NL day-ahead prices

Generated 2026-12-28T13:04:33.468253+00:00 · 58 market days · 1392 hours · mean price 219.5 EUR/MWh

| Model | MAE (EUR/MWh) |
|---|---|
| GridPulse (P50) | **36.81** |
| Naive: same hour yesterday | 48.22 |
| Seasonal naive (weekday-aware) | 61.68 |

- Skill vs best naive: **23.7%** lower error
- RMSE: 67.02 EUR/MWh
- P10–P90 interval coverage: 87.1% (target 80%)

## Decision value (4.0 MWh/day at <= 1.0 MW, paid at actual prices, 58 days)

- Saving vs 08:00-start routine: **15,423 EUR** (28.0%)
- Share of perfect-foresight saving captured: **88.4%** (naive forecast: 78.0%)
