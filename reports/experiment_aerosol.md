# Experiment: CAMS aerosol (haze and Saharan dust) forecasts as model inputs

Same rolling-origin backtest with and without the aerosol inputs. MAE in €/MWh; 'dusty days' are the 10% of test days with the highest daytime aerosol optical depth. A gain counts as significant when the 95% bootstrap interval of the per-day error reduction is above zero.

| Market | Days | MAE without | MAE with | Change | Dusty-day change | Significant | Recommendation |
|---|---|---|---|---|---|---|---|
| DE-LU | 270 | 27.46 | 27.51 | -0.2% | +0.6% | no | keep off |
| NL | 269 | 28.14 | 28.03 | +0.4% | -0.7% | no | keep off |
| BE | 270 | 29.40 | 29.15 | +0.8% | -2.2% | no | keep off |
| AT | 270 | 27.21 | 27.41 | -0.7% | +3.9% | no | keep off |
| FR | 269 | 28.76 | 28.77 | -0.0% | +5.6% | no | keep off |
| CH | 270 | 21.21 | 20.47 | +3.5% | +8.9% | overall | enable |
| CZ | 270 | 32.11 | 32.07 | +0.1% | -1.0% | no | keep off |
| DK1 | 270 | 30.02 | 29.79 | +0.8% | -4.1% | no | keep off |
| DK2 | 270 | 32.64 | 32.29 | +1.1% | -3.5% | no | keep off |
| HU | 269 | 33.09 | 32.87 | +0.7% | +0.9% | no | keep off |
| IT-North | 270 | 15.76 | 15.74 | +0.1% | +3.1% | no | keep off |
| NO2 | 270 | 22.88 | 22.77 | +0.5% | +2.0% | no | keep off |
| PL | 270 | 34.66 | 34.66 | -0.0% | +1.4% | no | keep off |
| SE4 | 270 | 33.38 | 33.49 | -0.3% | +1.1% | no | keep off |
| SI | 270 | 29.69 | 29.24 | +1.5% | +4.2% | no | keep off |

Aerosol data: Copernicus Atmosphere Monitoring Service (CAMS) global forecasts, CC BY 4.0, via Open-Meteo. Training uses the CAMS forecast archive, whose first forecast hours sit close to the analysis, so live gains may be somewhat smaller; live accuracy monitoring tracks the real effect.
