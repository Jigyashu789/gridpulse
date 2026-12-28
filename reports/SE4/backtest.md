# Backtest — SE4 day-ahead prices

Generated 2026-12-28T13:18:20.699915+00:00 · 60 market days · 1440 hours · mean price 210.9 EUR/MWh

| Model | MAE (EUR/MWh) |
|---|---|
| GridPulse (P50) | **43.84** |
| Naive: same hour yesterday | 54.25 |
| Seasonal naive (weekday-aware) | 70.47 |

- Skill vs best naive: **19.2%** lower error
- RMSE: 61.48 EUR/MWh
- P10–P90 interval coverage: 83.4% (target 80%)

## Decision value (4.0 MWh/day at <= 1.0 MW, paid at actual prices, 60 days)

- Saving vs 08:00-start routine: **15,631 EUR** (28.5%)
- Share of perfect-foresight saving captured: **83.3%** (naive forecast: 76.7%)
