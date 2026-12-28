# Backtest — DK2 day-ahead prices

Generated 2026-12-28T13:12:38.931875+00:00 · 60 market days · 1440 hours · mean price 222.9 EUR/MWh

| Model | MAE (EUR/MWh) |
|---|---|
| GridPulse (P50) | **45.32** |
| Naive: same hour yesterday | 54.83 |
| Seasonal naive (weekday-aware) | 70.32 |

- Skill vs best naive: **17.3%** lower error
- RMSE: 74.19 EUR/MWh
- P10–P90 interval coverage: 84.9% (target 80%)

## Decision value (4.0 MWh/day at <= 1.0 MW, paid at actual prices, 60 days)

- Saving vs 08:00-start routine: **17,058 EUR** (29.4%)
- Share of perfect-foresight saving captured: **87.7%** (naive forecast: 78.8%)
