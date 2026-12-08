# Backtest — CZ day-ahead prices

Generated 2026-12-08T10:56:12.790252+00:00 · 60 market days · 1440 hours · mean price 243.2 EUR/MWh

| Model | MAE (EUR/MWh) |
|---|---|
| GridPulse (P50) | **47.25** |
| Naive: same hour yesterday | 50.95 |
| Seasonal naive (weekday-aware) | 57.90 |

- Skill vs best naive: **7.3%** lower error
- RMSE: 74.13 EUR/MWh
- P10–P90 interval coverage: 74.0% (target 80%)

## Decision value (4.0 MWh/day at <= 1.0 MW, paid at actual prices, 60 days)

- Saving vs 08:00-start routine: **14,786 EUR** (24.1%)
- Share of perfect-foresight saving captured: **81.9%** (naive forecast: 80.5%)
