# Backtest — FR day-ahead prices

Generated 2026-12-14T20:55:11.406229+00:00 · 59 market days · 1416 hours · mean price 210.2 EUR/MWh

| Model | MAE (EUR/MWh) |
|---|---|
| GridPulse (P50) | **42.12** |
| Naive: same hour yesterday | 48.48 |
| Seasonal naive (weekday-aware) | 57.22 |

- Skill vs best naive: **13.1%** lower error
- RMSE: 57.10 EUR/MWh
- P10–P90 interval coverage: 77.5% (target 80%)

## Decision value (4.0 MWh/day at <= 1.0 MW, paid at actual prices, 59 days)

- Saving vs 08:00-start routine: **14,052 EUR** (27.4%)
- Share of perfect-foresight saving captured: **85.7%** (naive forecast: 81.5%)
