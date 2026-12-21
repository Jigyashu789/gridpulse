# Backtest — CH day-ahead prices

Generated 2026-12-21T11:57:29.701845+00:00 · 60 market days · 1440 hours · mean price 253.0 EUR/MWh

| Model | MAE (EUR/MWh) |
|---|---|
| GridPulse (P50) | **23.40** |
| Naive: same hour yesterday | 26.82 |
| Seasonal naive (weekday-aware) | 29.70 |

- Skill vs best naive: **12.7%** lower error
- RMSE: 36.65 EUR/MWh
- P10–P90 interval coverage: 80.8% (target 80%)

## Decision value (4.0 MWh/day at <= 1.0 MW, paid at actual prices, 60 days)

- Saving vs 08:00-start routine: **12,055 EUR** (18.9%)
- Share of perfect-foresight saving captured: **93.7%** (naive forecast: 90.3%)
