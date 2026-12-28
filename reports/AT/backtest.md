# Backtest — AT day-ahead prices

Generated 2026-12-28T13:06:49.193504+00:00 · 60 market days · 1440 hours · mean price 255.4 EUR/MWh

| Model | MAE (EUR/MWh) |
|---|---|
| GridPulse (P50) | **40.15** |
| Naive: same hour yesterday | 44.42 |
| Seasonal naive (weekday-aware) | 53.70 |

- Skill vs best naive: **9.6%** lower error
- RMSE: 65.25 EUR/MWh
- P10–P90 interval coverage: 79.9% (target 80%)

## Decision value (4.0 MWh/day at <= 1.0 MW, paid at actual prices, 60 days)

- Saving vs 08:00-start routine: **15,387 EUR** (23.7%)
- Share of perfect-foresight saving captured: **89.3%** (naive forecast: 86.3%)
