# Backtest — BE day-ahead prices

Generated 2026-12-14T20:52:34.389728+00:00 · 60 market days · 1440 hours · mean price 224.9 EUR/MWh

| Model | MAE (EUR/MWh) |
|---|---|
| GridPulse (P50) | **39.10** |
| Naive: same hour yesterday | 46.57 |
| Seasonal naive (weekday-aware) | 58.18 |

- Skill vs best naive: **16.0%** lower error
- RMSE: 58.72 EUR/MWh
- P10–P90 interval coverage: 81.2% (target 80%)

## Decision value (4.0 MWh/day at <= 1.0 MW, paid at actual prices, 60 days)

- Saving vs 08:00-start routine: **14,696 EUR** (25.6%)
- Share of perfect-foresight saving captured: **86.8%** (naive forecast: 83.0%)
