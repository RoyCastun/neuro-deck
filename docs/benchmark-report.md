# Informe de benchmark

Generado por `npm run bench`. No editar a mano.

- 12 semillas pareadas (101–112); media ± desviación estándar muestral.
- 7 s simulados; tormenta de 2 a 5 s (GABA ×0.35, E→E ×1.6).
- Consigna R_ref = 0.25; umbral de crisis R = 0.35. Open-Loop: 20 Hz, 5 ms, 8 mW/mm², encendido toda la corrida.
- ΔT escalada (modelo didáctico). Energía e irradiancia referidas a la punta de la fibra.
- El tiempo hasta supresión va desde que R supera el umbral de crisis hasta que queda por debajo al menos 300 ms; solo promedia las corridas suprimidas. Puede haber recaídas: las recoge la columna «Sobre umbral».
- «Igualada»: 40 Hz, 12.5 ms (total) o 20 ms (en crisis) durante toda la corrida, con la irradiancia que iguala la energía media de PID y MPC en ese periodo.
- «I en reposo» es la irradiancia media antes de la tormenta: luz gastada sin necesidad.
- χ es una medida de sincronía basada en voltaje que ningún controlador ve.
- La latencia es tiempo real, medida con varias corridas en paralelo.

## ChR2 en interneuronas PV+ (470 nm)

Cobertura óptica a I_max = 15 mW/mm²: 49.2 ± 4.3 % de la población diana recibe irradiancia útil (≥ 0.025 mW/mm² locales, la que iguala la reobase); mediana local 0.024 ± 0.006 mW/mm².

| Modo | R en crisis | χ en crisis | Suprimidas | Sobre umbral (% tiempo) | Tiempo hasta supresión (ms) | Tasa E (Hz) | E calladas (%) | Energía total (mJ/mm²) | Energía en crisis (mJ/mm²) | I en reposo (mW/mm²) | Pico ΔT (°C) | Latencia (ms) |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| OFF | 0.655 ± 0.026 | 0.783 ± 0.017 | 0/12 | 99.6 ± 0.3 | no suprimida | 19.7 ± 0.7 | 0.00 ± 0.00 | 0.00 ± 0.00 | 0.00 ± 0.00 | 0.00 ± 0.00 | 0.00 ± 0.00 | 0.001 ± 0.001 |
| Open-Loop | 0.673 ± 0.037 | 0.809 ± 0.015 | 0/12 | 98.4 ± 1.0 | no suprimida | 19.2 ± 0.7 | 0.00 ± 0.00 | 5.60 ± 0.00 | 2.40 ± 0.00 | 0.800 ± 0.000 | 0.094 ± 0.000 | 0.000 ± 0.000 |
| Open-Loop (energía total igualada) | 0.367 ± 0.032 | 0.602 ± 0.045 | 2/12 | 54.9 ± 12.5 | 979.0 ± 304.1 | 10.7 ± 0.8 | 2.99 ± 1.83 | 23.9 ± 0.0 | 10.2 ± 0.0 | 3.42 ± 0.00 | 0.399 ± 0.000 | 0.000 ± 0.000 |
| Open-Loop (energía en crisis igualada) | 0.266 ± 0.025 | 0.389 ± 0.056 | 12/12 | 19.9 ± 8.0 | 726.0 ± 508.2 | 7.05 ± 0.77 | 15.9 ± 3.2 | 47.3 ± 0.0 | 20.3 ± 0.0 | 6.76 ± 0.00 | 0.788 ± 0.000 | 0.000 ± 0.000 |
| PID | 0.271 ± 0.004 | 0.570 ± 0.038 | 12/12 | 23.3 ± 2.5 | 441.3 ± 277.8 | 7.86 ± 0.40 | 2.15 ± 1.29 | 27.9 ± 4.7 | 24.2 ± 3.2 | 0.684 ± 0.838 | 0.802 ± 0.118 | 0.004 ± 0.002 |
| MPC | 0.242 ± 0.010 | 0.470 ± 0.020 | 12/12 | 13.1 ± 2.0 | 376.3 ± 451.9 | 7.63 ± 0.31 | 3.51 ± 1.81 | 19.9 ± 3.3 | 16.4 ± 2.3 | 0.766 ± 0.455 | 0.547 ± 0.091 | 0.488 ± 0.105 |

Tasa E basal, antes de la crisis: 6.81 ± 0.24 Hz.

Diferencias pareadas por semilla (negativo = el primero es menor):

| Comparación | ΔR | Δχ | ΔEnergía total | ΔEnergía en crisis |
|---|---|---|---|---|
| PID − OFF | -0.384 ± 0.028 | -0.213 ± 0.035 | 27.9 ± 4.7 | 24.2 ± 3.2 |
| MPC − OFF | -0.413 ± 0.029 | -0.313 ± 0.016 | 19.9 ± 3.3 | 16.4 ± 2.3 |
| PID − Open-Loop | -0.402 ± 0.039 | -0.239 ± 0.036 | 22.3 ± 4.7 | 21.8 ± 3.2 |
| MPC − Open-Loop | -0.431 ± 0.040 | -0.339 ± 0.020 | 14.3 ± 3.3 | 14.0 ± 2.3 |
| PID − Open-Loop (energía total igualada) | -0.096 ± 0.030 | -0.032 ± 0.055 | 4.02 ± 4.73 | 13.9 ± 3.2 |
| MPC − Open-Loop (energía total igualada) | -0.125 ± 0.026 | -0.132 ± 0.035 | -4.02 ± 3.26 | 6.18 ± 2.28 |
| PID − Open-Loop (energía en crisis igualada) | 0.004 ± 0.022 | 0.181 ± 0.068 | -19.4 ± 4.7 | 3.87 ± 3.20 |
| MPC − Open-Loop (energía en crisis igualada) | -0.025 ± 0.016 | 0.081 ± 0.041 | -27.5 ± 3.3 | -3.87 ± 2.28 |
| MPC − PID | -0.029 ± 0.006 | -0.100 ± 0.039 | -8.05 ± 2.32 | -7.74 ± 1.94 |

## Opsina inhibitoria en excitatorias (ámbar)

Cobertura óptica a I_max = 15 mW/mm²: 43.2 ± 4.4 % de la población diana recibe irradiancia útil (≥ 0.046 mW/mm² locales, la que iguala la reobase); mediana local 0.029 ± 0.009 mW/mm².

| Modo | R en crisis | χ en crisis | Suprimidas | Sobre umbral (% tiempo) | Tiempo hasta supresión (ms) | Tasa E (Hz) | E calladas (%) | Energía total (mJ/mm²) | Energía en crisis (mJ/mm²) | I en reposo (mW/mm²) | Pico ΔT (°C) | Latencia (ms) |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| OFF | 0.655 ± 0.026 | 0.783 ± 0.017 | 0/12 | 99.6 ± 0.3 | no suprimida | 19.7 ± 0.7 | 0.00 ± 0.00 | 0.00 ± 0.00 | 0.00 ± 0.00 | 0.00 ± 0.00 | 0.00 ± 0.00 | 0.000 ± 0.000 |
| Open-Loop | 0.645 ± 0.037 | 0.787 ± 0.023 | 0/12 | 99.1 ± 0.6 | no suprimida | 19.5 ± 0.9 | 0.00 ± 0.00 | 5.60 ± 0.00 | 2.40 ± 0.00 | 0.800 ± 0.000 | 0.094 ± 0.000 | 0.000 ± 0.000 |
| Open-Loop (energía total igualada) | 0.433 ± 0.024 | 0.679 ± 0.029 | 0/12 | 77.7 ± 8.1 | no suprimida | 13.7 ± 1.2 | 0.00 ± 0.00 | 33.6 ± 0.0 | 14.4 ± 0.0 | 4.80 ± 0.00 | 0.560 ± 0.000 | 0.000 ± 0.000 |
| Open-Loop (energía en crisis igualada) | 0.322 ± 0.044 | 0.526 ± 0.083 | 7/12 | 38.7 ± 16.1 | 887.1 ± 376.0 | 8.85 ± 1.44 | 8.13 ± 3.78 | 67.4 ± 0.0 | 29.2 ± 0.0 | 10.2 ± 0.0 | 1.07 ± 0.00 | 0.000 ± 0.000 |
| PID | 0.327 ± 0.034 | 0.613 ± 0.038 | 4/12 | 39.8 ± 13.0 | 457.5 ± 146.7 | 9.11 ± 1.02 | 0.868 ± 0.823 | 36.5 ± 3.7 | 34.0 ± 4.0 | 0.340 ± 0.199 | 1.06 ± 0.11 | 0.002 ± 0.001 |
| MPC | 0.315 ± 0.037 | 0.555 ± 0.033 | 5/12 | 35.7 ± 14.4 | 888.4 ± 657.7 | 8.96 ± 0.58 | 1.88 ± 1.56 | 30.6 ± 6.0 | 27.1 ± 6.0 | 0.574 ± 0.354 | 0.878 ± 0.191 | 0.371 ± 0.081 |

Tasa E basal, antes de la crisis: 6.81 ± 0.24 Hz.

Diferencias pareadas por semilla (negativo = el primero es menor):

| Comparación | ΔR | Δχ | ΔEnergía total | ΔEnergía en crisis |
|---|---|---|---|---|
| PID − OFF | -0.327 ± 0.057 | -0.170 ± 0.046 | 36.5 ± 3.7 | 34.0 ± 4.0 |
| MPC − OFF | -0.340 ± 0.060 | -0.227 ± 0.042 | 30.6 ± 6.0 | 27.1 ± 6.0 |
| PID − Open-Loop | -0.318 ± 0.061 | -0.174 ± 0.048 | 30.9 ± 3.7 | 31.6 ± 4.0 |
| MPC − Open-Loop | -0.330 ± 0.064 | -0.231 ± 0.043 | 25.0 ± 6.0 | 24.7 ± 6.0 |
| PID − Open-Loop (energía total igualada) | -0.105 ± 0.023 | -0.066 ± 0.025 | 2.95 ± 3.72 | 19.6 ± 4.0 |
| MPC − Open-Loop (energía total igualada) | -0.118 ± 0.026 | -0.124 ± 0.019 | -2.95 ± 6.01 | 12.7 ± 6.0 |
| PID − Open-Loop (energía en crisis igualada) | 0.005 ± 0.016 | 0.087 ± 0.052 | -30.8 ± 3.7 | 4.83 ± 3.98 |
| MPC − Open-Loop (energía en crisis igualada) | -0.007 ± 0.017 | 0.030 ± 0.055 | -36.7 ± 6.0 | -2.06 ± 6.04 |
| MPC − PID | -0.012 ± 0.014 | -0.058 ± 0.014 | -5.89 ± 3.47 | -6.89 ± 3.47 |

Corridas con valores no finitos: 0 de 144. Máximo de g·dt: 4.04 (RK4 subdivide a partir de 1).
