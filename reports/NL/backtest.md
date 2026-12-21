# Backtest — NL day-ahead prices

Generated 2026-12-21T11:50:08.950186+00:00 · 58 market days · 1392 hours · mean price 224.6 EUR/MWh

| Model | MAE (EUR/MWh) |
|---|---|
| GridPulse (P50) | **39.84** |
| Naive: same hour yesterday | 52.35 |
| Seasonal naive (weekday-aware) | 64.06 |

- Skill vs best naive: **23.9%** lower error
- RMSE: 69.05 EUR/MWh
- P10–P90 interval coverage: 83.4% (target 80%)

## Decision value (4.0 MWh/day at <= 1.0 MW, paid at actual prices, 58 days)

- Saving vs 08:00-start routine: **15,556 EUR** (27.8%)
- Share of perfect-foresight saving captured: **89.6%** (naive forecast: 79.5%)
