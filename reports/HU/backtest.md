# Backtest — HU day-ahead prices

Generated 2026-12-28T13:13:46.954298+00:00 · 58 market days · 1392 hours · mean price 268.0 EUR/MWh

| Model | MAE (EUR/MWh) |
|---|---|
| GridPulse (P50) | **50.17** |
| Naive: same hour yesterday | 60.49 |
| Seasonal naive (weekday-aware) | 67.63 |

- Skill vs best naive: **17.1%** lower error
- RMSE: 82.92 EUR/MWh
- P10–P90 interval coverage: 82.7% (target 80%)

## Decision value (4.0 MWh/day at <= 1.0 MW, paid at actual prices, 58 days)

- Saving vs 08:00-start routine: **16,297 EUR** (25.1%)
- Share of perfect-foresight saving captured: **85.2%** (naive forecast: 83.5%)
