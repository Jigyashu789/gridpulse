# Backtest — HU day-ahead prices

Generated 2026-12-08T11:44:22.297242+00:00 · 59 market days · 1416 hours · mean price 279.3 EUR/MWh

| Model | MAE (EUR/MWh) |
|---|---|
| GridPulse (P50) | **41.59** |
| Naive: same hour yesterday | 52.18 |
| Seasonal naive (weekday-aware) | 54.03 |

- Skill vs best naive: **20.3%** lower error
- RMSE: 68.11 EUR/MWh
- P10–P90 interval coverage: 77.5% (target 80%)

## Decision value (4.0 MWh/day at <= 1.0 MW, paid at actual prices, 59 days)

- Saving vs 08:00-start routine: **13,194 EUR** (20.7%)
- Share of perfect-foresight saving captured: **85.4%** (naive forecast: 77.0%)
