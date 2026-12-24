# Neuro-Deck

Simulador 3D de optogenética en circuito cerrado. Una red cortical de 300 neuronas entra en hipersincronía y un controlador decide cuánta luz aplicar para romperla, con cuatro modos comparables: OFF, Open-Loop, PID y MPC.

**Demo:** https://roycastun.github.io/neuro-deck/ · **Repositorio:** https://github.com/RoyCastun/neuro-deck

![Neuro-Deck conteniendo una tormenta con el modo MPC](docs/demo.gif)

*Tormenta con MPC, de t ≈ 1.5 a 6.5 s a velocidad 1×. Para la grabación se ocultó la columna de controles.*

> **Uso exclusivamente educativo y de investigación computacional.** No es un dispositivo médico y no sirve para diseñar protocolos experimentales in vivo. La interfaz muestra por defecto **«ΔT escalada (modelo didáctico)»**: la temperatura está exagerada unas 5 veces (ver [Límites](#límites-conocidos)).

## Resultados

12 semillas pareadas, ChR2 en interneuronas PV+, media ± desviación estándar. Tabla completa, con la opsina ámbar y las diferencias pareadas: [docs/benchmark-report.md](docs/benchmark-report.md).

| Modo | R en crisis | χ en crisis | Suprimidas | E calladas (%) | Energía total / en crisis (mJ/mm²) | Pico ΔT escalada (°C) |
|---|---|---|---|---|---|---|
| OFF | 0.655 ± 0.026 | 0.783 ± 0.017 | 0/12 | 0 | 0 / 0 | 0 |
| Open-Loop (20 Hz, 5 ms) | 0.673 ± 0.037 | 0.809 ± 0.015 | 0/12 | 0 | 5.6 / 2.4 | 0.09 |
| Open-Loop, energía total igualada | 0.367 ± 0.032 | 0.602 ± 0.045 | 2/12 | 3.0 | 23.9 / 10.2 | 0.40 |
| Open-Loop, energía en crisis igualada | 0.266 ± 0.025 | 0.389 ± 0.056 | 12/12 | 15.9 | 47.3 / 20.3 | 0.79 |
| PID | 0.271 ± 0.004 | 0.570 ± 0.038 | 12/12 | 2.2 | 27.9 / 24.2 | 0.80 |
| MPC | 0.242 ± 0.010 | 0.470 ± 0.020 | 12/12 | 3.5 | 19.9 / 16.4 | 0.55 |

**Qué demuestra y qué no:**

- PID y MPC reducen la sincronía frente a OFF en todas las semillas, según R y según χ (Golomb), una medida de voltaje que los controladores no ven.
- **La ventaja principal del lazo cerrado es saber cuándo y cuánto iluminar.** Con luz similar durante la crisis, un Open-Loop fijo iguala al PID en R y obtiene un χ menor que ambos. Pero, como no detecta la crisis, ilumina siempre: gasta 2.4 veces la energía total del MPC y calla al 16 % de las neuronas excitatorias.
- «Suprimida» significa R < 0.35 durante al menos 300 ms. Hay recaídas: tras la detección, R sigue sobre el umbral el 23 % del tiempo con PID y el 13 % con MPC.
- Con la opsina ámbar el control es peor: 4/12 crisis suprimidas con PID y 5/12 con MPC.

**¿Por qué el MPC se calienta más que el Open-Loop de energía total igualada (0.55 frente a 0.40 °C) si gasta menos?** ΔT responde a la potencia reciente (τ = 2 s), no a la energía de toda la corrida. El MPC concentra 16.4 de sus 19.9 mJ/mm² en los 3 s de crisis; el Open-Loop reparte 23.9 en 7 s y solo entrega 10.2 en ese intervalo.

## Uso

Requiere Node ≥ 22.12.

```bash
npm ci
npm run dev         # desarrollo
npm run typecheck   # src/sim se comprueba sin tipos de DOM
npm test
npm run bench       # regenera docs/benchmark-report.md
npm run identify    # reajusta el modelo interno del MPC
npm run build && npm run preview
```

**GitHub Pages:** en *Settings → Pages → Source* elige **GitHub Actions**. Cada push a `main` publica. La ruta base se deduce del nombre del repositorio; sin `BASE_PATH`, el build usa rutas relativas.

## Arquitectura

```mermaid
flowchart LR
  subgraph Worker
    C[Controlador<br/>cada 10 ms] --> S[Supervisor<br/>I máx. y ΔT] --> O[Óptica] --> N[Red + opsina<br/>paso 0.25 ms]
    N --> R[Observables causales] --> C
  end
  R -- snapshot Float32Array --> M[Hilo principal]
  M -- buffer reciclado y comandos --> C
  M --> T[Three.js]
  M --> G[Canvas 2D]
  M --> H[HUD en React]
```

- `src/sim/`: TypeScript puro, sin React, DOM ni Three.js. Lo usan el worker, los tests y el benchmark.
- `src/sim/params.ts`: todos los parámetros, con unidad y origen.
- `src/worker/`, `src/render/`, `src/ui/`: protocolo, escena e interfaz.

## Modelo

Unidades: ms, mV, mW/mm², °C. Corriente positiva = despolarizante. Las corrientes van normalizadas por capacitancia (mV/ms) y las conductancias en ms⁻¹.

**Neuronas** (Izhikevich, 80 % RS y 20 % FS; RK4 con subpasos si `g·dt > 1`)

```
dv/dt = 0.04v² + 5v + 140 − u + I_syn + I_opsina + I_fondo      du/dt = a(bv − u)
I_syn = g_e(E_e − v) + s_i·g_i(E_i − v)                         E_e = 0, E_i = −70
```

La tormenta multiplica la corriente GABA por `s_i = 0.35` al evaluarla, sin tocar el estado `g_i`, y los incrementos E→E por 1.6.

**ChR2 de 4 estados**

```
dC1/dt = Gr·C2 + Gd1·O1 − k1·C1
dO1/dt = k1·C1 − (Gd1 + e12)O1 + e21·O2
dO2/dt = k2·C2 + e12·O1 − (Gd2 + e21)O2
dC2/dt = Gd2·O2 − (k2 + Gr)C2
k = ε·F·p     F = σ_ret·I·λ/(hc·w_loss)
I_ChR2 = g(O1 + γO2)·G(v)·(E − v)     G(v) = [1 − e^(−(v−E)/40)] / [(v−E)/15]
```

**Óptica y temperatura**

```
T(z, r) = ρ²/[(Sz + 1)(z + ρ)²] · exp(−2r²/w(z)²)     ρ = r_f√((n/NA)² − 1)
dΔT/dt = (κI − ΔT)/τ_T
```

`I(t)` es la irradiancia **media en la punta** de la fibra, P/(π·r_f²). En el eje se toma esa media; un haz gaussiano que conservara la potencia tendría hasta el doble. A potencia máxima, el 49 % de las PV+ recibe luz útil: al menos 0.0246 mW/mm² locales, la irradiancia cuya fotocorriente a −65 mV, tras 200 ms de luz continua, iguala la reobase (4 mV/ms). Para la opsina ámbar el umbral es 0.0462 mW/mm² y la cobertura, el 43 %.

**Sincronía:** parámetro de Kuramoto sobre fases entre disparos, corregido por tamaño finito, `R² = (n·R₀² − 1)/(n − 1)`, con 0 si `n < 2`. Las neuronas que callan más de `min(1000, max(3·ISI, 150))` ms se excluyen, y R se atenúa si participa menos del 15 % de las excitatorias.

**Estado en el HUD**, por orden de prioridad:

1. *Hipersincronía*: R superó 0.35 en algún momento de los últimos 250 ms simulados, haya o no tormenta.
2. *Tormenta contenida*: la ventana de tormenta está activa y no se cumple lo anterior.
3. *Nominal*: el resto.

**MPC** (30 pasos de 10 ms)

```
ȧ = (φ(u)h − a)/τ_a     ḣ = (1 − h)/τ_rec − βφ(u)h     ṙ = (d − r)/τ_r − b·a·r     φ(u) = u/(u + I_s)
J = Σ w_R·max(0, r − R_ref)² + w_u(u/I_max)² + w_Δ(Δu/I_max)² + w_T·max(0, (θ − θ_aviso)/(θ_max − θ_aviso))²
```

- `d` es una perturbación estimada en línea: el controlador no sabe cuándo llega la tormenta.
- Los parámetros se identifican por separado para cada opsina, con semillas distintas a las del benchmark.
- Gradiente por adjunto y tres arranques. `θ_k ≤ θ_max` se impone recorriendo el horizonte hacia adelante y recortando cada `u_k` según la temperatura que dejan los anteriores. Es una retracción factible, no una proyección euclídea.

## Decisiones sobre los parámetros

- **σ_ret = 12×10⁻²⁰ m² por defecto**, el valor de Williams et al. (2013). Es 10 veces mayor que el 1.2×10⁻²⁰ m² de otros autores porque, según su Tabla 1, lo aumentaron para ajustar la relación Iss/Ip de sus datos. F escala igual: `0.0006·I·λ/w_loss` frente a `0.00006` (λ en nm). El código la calcula desde σ y hay un test para ambos valores.
- **S0.** `θ = 100·I` se interpreta como la conversión de mW/mm² a mW/cm²; el umbral queda en 0.001 mW/mm².
- **Gr.** La tabla publicada imprime `4.34587×10⁵ ms⁻¹`, físicamente imposible. Se usa `10⁻⁵`, que da una recuperación de unos 5 s a −70 mV. Es una interpretación de este proyecto.
- **Consigna y umbral.** El umbral de crisis siempre fue R = 0.35. La consigna era la misma, y el lazo oscilaba a su alrededor sin suprimir ninguna crisis de forma sostenida; tras ese primer benchmark se bajó a 0.25. La consigna y las ganancias se ajustaron con semillas 9001–9004, ajenas al benchmark (101–112).
- **Pesos sinápticos, ruido y tormenta** se calibraron para un basal de unos 7 Hz (E) y 20 Hz (I).

## Límites conocidos

- **Temperatura:** a 15 mW/mm², una fibra de 0.1 mm de radio emite unos 0.47 mW y una cota simple por conducción da ≲ 0.35 °C a 0.2 mm. La escala didáctica, activa por defecto (κ = 0.12 °C por mW/mm², unas 5 veces la aproximada), la exagera para que el limitador tenga función. La UI permite pasar a una escala física aproximada (κ = 0.023); el cambio reinicia la corrida para no mezclar escalas.
- **Luz innecesaria:** en reposo, las fluctuaciones rozan la consigna y PID y MPC gastan de media unos 0.7–0.8 mW/mm² antes de la crisis.
- **Dispersión óptica:** `S = 11.2 mm⁻¹` se atribuye habitualmente a Aravanis et al. 2007, pero no se ha contrastado con el texto original.
- **Opsina ámbar:** es una bomba fenomenológica, no un modelo cinético publicado.
- **Determinismo:** la misma semilla da los mismos bits en el mismo motor de JavaScript. Entre motores pueden diferir funciones como `exp`.
- Izhikevich no reproduce el bloqueo por despolarización, relevante con mucha luz sobre PV+.

## Referencias

- Williams JC et al. (2013). *Computational Optogenetics: Empirically-Derived Voltage- and Light-Sensitive Channelrhodopsin-2 Model.* PLoS Comput Biol 9(9): e1003220. [doi:10.1371/journal.pcbi.1003220](https://doi.org/10.1371/journal.pcbi.1003220). Fuente de los parámetros de ChR2 (Tabla 1).
- Grossman N, Nikolic K, Toumazou C, Degenaar P (2011). *Modeling Study of the Light Stimulation of a Neuron Cell With Channelrhodopsin-2 Mutants.* IEEE Trans Biomed Eng 58(6): 1742–1751. [doi:10.1109/TBME.2011.2114883](https://doi.org/10.1109/tbme.2011.2114883). Contexto; no se consultó el texto completo.

## Licencia

[MIT](LICENSE)
