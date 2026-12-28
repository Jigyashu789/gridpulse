# Backtest — NO2 day-ahead prices

Generated 2026-12-28T13:16:02.693059+00:00 · 60 market days · 1440 hours · mean price 198.9 EUR/MWh

| Model | MAE (EUR/MWh) |
|---|---|
| GridPulse (P50) | **25.79** |
| Naive: same hour yesterday | 26.62 |
| Seasonal naive (weekday-aware) | 33.95 |

- Skill vs best naive: **3.1%** lower error
- RMSE: 39.57 EUR/MWh
- P10–P90 interval coverage: 82.6% (target 80%)

## Decision value (4.0 MWh/day at <= 1.0 MW, paid at actual prices, 60 days)

- Saving vs 08:00-start routine: **9,236 EUR** (18.2%)
- Share of perfect-foresight saving captured: **89.0%** (naive forecast: 89.9%)
