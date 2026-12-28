# Backtest — BE day-ahead prices

Generated 2026-12-28T13:05:42.049995+00:00 · 60 market days · 1440 hours · mean price 215.7 EUR/MWh

| Model | MAE (EUR/MWh) |
|---|---|
| GridPulse (P50) | **36.03** |
| Naive: same hour yesterday | 42.49 |
| Seasonal naive (weekday-aware) | 54.55 |

- Skill vs best naive: **15.2%** lower error
- RMSE: 56.50 EUR/MWh
- P10–P90 interval coverage: 84.1% (target 80%)

## Decision value (4.0 MWh/day at <= 1.0 MW, paid at actual prices, 60 days)

- Saving vs 08:00-start routine: **15,225 EUR** (27.3%)
- Share of perfect-foresight saving captured: **90.8%** (naive forecast: 81.4%)
