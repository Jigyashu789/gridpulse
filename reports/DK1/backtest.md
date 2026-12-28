# Backtest — DK1 day-ahead prices

Generated 2026-12-28T13:11:27.587067+00:00 · 60 market days · 1440 hours · mean price 217.2 EUR/MWh

| Model | MAE (EUR/MWh) |
|---|---|
| GridPulse (P50) | **43.36** |
| Naive: same hour yesterday | 49.31 |
| Seasonal naive (weekday-aware) | 64.58 |

- Skill vs best naive: **12.1%** lower error
- RMSE: 74.42 EUR/MWh
- P10–P90 interval coverage: 82.0% (target 80%)

## Decision value (4.0 MWh/day at <= 1.0 MW, paid at actual prices, 60 days)

- Saving vs 08:00-start routine: **15,226 EUR** (26.9%)
- Share of perfect-foresight saving captured: **86.4%** (naive forecast: 78.5%)
