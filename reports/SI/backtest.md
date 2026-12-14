# Backtest — SI day-ahead prices

Generated 2026-12-14T21:08:03.462490+00:00 · 60 market days · 1440 hours · mean price 270.3 EUR/MWh

| Model | MAE (EUR/MWh) |
|---|---|
| GridPulse (P50) | **41.77** |
| Naive: same hour yesterday | 46.92 |
| Seasonal naive (weekday-aware) | 51.22 |

- Skill vs best naive: **11.0%** lower error
- RMSE: 67.07 EUR/MWh
- P10–P90 interval coverage: 76.2% (target 80%)

## Decision value (4.0 MWh/day at <= 1.0 MW, paid at actual prices, 60 days)

- Saving vs 08:00-start routine: **14,272 EUR** (21.5%)
- Share of perfect-foresight saving captured: **87.5%** (naive forecast: 82.2%)
