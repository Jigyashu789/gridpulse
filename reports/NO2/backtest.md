# Backtest — NO2 day-ahead prices

Generated 2026-12-08T12:15:46.253187+00:00 · 60 market days · 1440 hours · mean price 190.2 EUR/MWh

| Model | MAE (EUR/MWh) |
|---|---|
| GridPulse (P50) | **27.33** |
| Naive: same hour yesterday | 30.02 |
| Seasonal naive (weekday-aware) | 37.11 |

- Skill vs best naive: **9.0%** lower error
- RMSE: 41.52 EUR/MWh
- P10–P90 interval coverage: 82.2% (target 80%)

## Decision value (4.0 MWh/day at <= 1.0 MW, paid at actual prices, 60 days)

- Saving vs 08:00-start routine: **7,911 EUR** (16.4%)
- Share of perfect-foresight saving captured: **79.9%** (naive forecast: 78.4%)
