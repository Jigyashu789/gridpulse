# Backtest — FR day-ahead prices

Generated 2026-12-21T11:55:40.189245+00:00 · 59 market days · 1416 hours · mean price 205.6 EUR/MWh

| Model | MAE (EUR/MWh) |
|---|---|
| GridPulse (P50) | **42.47** |
| Naive: same hour yesterday | 48.06 |
| Seasonal naive (weekday-aware) | 56.56 |

- Skill vs best naive: **11.6%** lower error
- RMSE: 56.85 EUR/MWh
- P10–P90 interval coverage: 76.4% (target 80%)

## Decision value (4.0 MWh/day at <= 1.0 MW, paid at actual prices, 59 days)

- Saving vs 08:00-start routine: **13,872 EUR** (27.5%)
- Share of perfect-foresight saving captured: **87.4%** (naive forecast: 87.3%)
