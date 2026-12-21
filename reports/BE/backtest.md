# Backtest — BE day-ahead prices

Generated 2026-12-21T11:51:58.832788+00:00 · 60 market days · 1440 hours · mean price 221.1 EUR/MWh

| Model | MAE (EUR/MWh) |
|---|---|
| GridPulse (P50) | **38.29** |
| Naive: same hour yesterday | 46.37 |
| Seasonal naive (weekday-aware) | 56.64 |

- Skill vs best naive: **17.4%** lower error
- RMSE: 58.27 EUR/MWh
- P10–P90 interval coverage: 82.1% (target 80%)

## Decision value (4.0 MWh/day at <= 1.0 MW, paid at actual prices, 60 days)

- Saving vs 08:00-start routine: **15,099 EUR** (26.6%)
- Share of perfect-foresight saving captured: **88.6%** (naive forecast: 85.4%)
