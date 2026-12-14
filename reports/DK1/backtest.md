# Backtest — DK1 day-ahead prices

Generated 2026-12-14T20:59:03.302142+00:00 · 60 market days · 1440 hours · mean price 222.6 EUR/MWh

| Model | MAE (EUR/MWh) |
|---|---|
| GridPulse (P50) | **46.81** |
| Naive: same hour yesterday | 53.59 |
| Seasonal naive (weekday-aware) | 68.20 |

- Skill vs best naive: **12.7%** lower error
- RMSE: 77.31 EUR/MWh
- P10–P90 interval coverage: 81.0% (target 80%)

## Decision value (4.0 MWh/day at <= 1.0 MW, paid at actual prices, 60 days)

- Saving vs 08:00-start routine: **15,089 EUR** (26.3%)
- Share of perfect-foresight saving captured: **86.3%** (naive forecast: 81.1%)
