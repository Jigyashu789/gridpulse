# Backtest — HU day-ahead prices

Generated 2026-12-21T12:04:56.597836+00:00 · 58 market days · 1392 hours · mean price 284.8 EUR/MWh

| Model | MAE (EUR/MWh) |
|---|---|
| GridPulse (P50) | **50.75** |
| Naive: same hour yesterday | 62.05 |
| Seasonal naive (weekday-aware) | 65.73 |

- Skill vs best naive: **18.2%** lower error
- RMSE: 83.50 EUR/MWh
- P10–P90 interval coverage: 83.3% (target 80%)

## Decision value (4.0 MWh/day at <= 1.0 MW, paid at actual prices, 58 days)

- Saving vs 08:00-start routine: **16,118 EUR** (24.1%)
- Share of perfect-foresight saving captured: **85.8%** (naive forecast: 79.2%)
