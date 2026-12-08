# Backtest — CH day-ahead prices

Generated 2026-12-08T10:41:09.712662+00:00 · 60 market days · 1440 hours · mean price 253.4 EUR/MWh

| Model | MAE (EUR/MWh) |
|---|---|
| GridPulse (P50) | **21.64** |
| Naive: same hour yesterday | 26.56 |
| Seasonal naive (weekday-aware) | 27.07 |

- Skill vs best naive: **18.5%** lower error
- RMSE: 36.04 EUR/MWh
- P10–P90 interval coverage: 78.2% (target 80%)

## Decision value (4.0 MWh/day at <= 1.0 MW, paid at actual prices, 60 days)

- Saving vs 08:00-start routine: **11,579 EUR** (18.4%)
- Share of perfect-foresight saving captured: **93.4%** (naive forecast: 88.8%)
