# Backtest — AT day-ahead prices

Generated 2026-12-21T11:53:46.547929+00:00 · 60 market days · 1440 hours · mean price 269.5 EUR/MWh

| Model | MAE (EUR/MWh) |
|---|---|
| GridPulse (P50) | **39.42** |
| Naive: same hour yesterday | 44.36 |
| Seasonal naive (weekday-aware) | 50.42 |

- Skill vs best naive: **11.1%** lower error
- RMSE: 65.33 EUR/MWh
- P10–P90 interval coverage: 81.8% (target 80%)

## Decision value (4.0 MWh/day at <= 1.0 MW, paid at actual prices, 60 days)

- Saving vs 08:00-start routine: **15,290 EUR** (22.6%)
- Share of perfect-foresight saving captured: **89.2%** (naive forecast: 84.9%)
