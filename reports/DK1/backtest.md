# Backtest — DK1 day-ahead prices

Generated 2026-12-08T11:13:12.417307+00:00 · 60 market days · 1440 hours · mean price 217.9 EUR/MWh

| Model | MAE (EUR/MWh) |
|---|---|
| GridPulse (P50) | **45.06** |
| Naive: same hour yesterday | 56.05 |
| Seasonal naive (weekday-aware) | 67.76 |

- Skill vs best naive: **19.6%** lower error
- RMSE: 74.93 EUR/MWh
- P10–P90 interval coverage: 80.1% (target 80%)

## Decision value (4.0 MWh/day at <= 1.0 MW, paid at actual prices, 60 days)

- Saving vs 08:00-start routine: **14,206 EUR** (25.7%)
- Share of perfect-foresight saving captured: **84.1%** (naive forecast: 79.6%)
