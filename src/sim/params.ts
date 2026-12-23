/**
 * Única fuente de parámetros. Unidades: ms, mV, mm, mW/mm², °C, mJ/mm².
 * Corrientes normalizadas por capacitancia (mV/ms), conductancias en ms⁻¹.
 *
 * Origen: [W] Williams et al. 2013, Tabla 1, doi:10.1371/journal.pcbi.1003220
 *         [E] valor habitual en la literatura
 *         [C] calibrado o supuesto en este proyecto
 */
import { IDENTIFIED } from './identified.ts';

export type Mode = 'off' | 'open' | 'pid' | 'mpc';
export type OpsinKind = 'chr2_pv' | 'amber_e';
export type ThermalScale = 'didactic' | 'physical';

export interface ReducedParams {
  /** semisaturación óptica efectiva, mW/mm² en la punta */
  Is: number;
  tauA: number;
  tauRec: number;
  /** desensibilización, ms⁻¹ */
  beta: number;
  tauR: number;
  /** eficacia de supresión, ms⁻¹ */
  b: number;
}

export const PARAMS = {
  time: {
    dt: 0.25,
    controlPeriod: 10,
    observePeriod: 2,
    telemetryPeriod: 4,
  },
  network: {
    n: 300, // [C] 250-400
    fracE: 0.8, // [E]
    size: { x: 0.6, y: 0.6, depth: 0.4 }, // [C] mm
    minDistance: 0.025, // [C] mm
    pLocal: 0.25, // [C]
    sigmaLocal: 0.15, // [C] mm
    pRandom: 0.03, // [C]
    delay: 1, // [E] ms
    /** Conductancia total entrante por tipo (ms⁻¹); se reparte entre las aristas. */
    wEE: 0.7, // [C]
    wEI: 0.6, // [C] E -> I
    wIE: 2.5, // [C] I -> E
    wII: 0.4, // [C]
    weightJitter: 0.5, // [C] uniforme en 1 ± jitter
  },
  neuron: {
    RS: { a: 0.02, b: 0.2, c: -65, d: 8 }, // [E] Izhikevich 2003
    FS: { a: 0.1, b: 0.2, c: -65, d: 2 }, // [E] Izhikevich 2003
    vPeak: 30, // [E]
    vFloor: -120, // [C] cota numérica
    v0: -65,
    /** Corriente mínima para disparo sostenido con b = 0.2: solución de (5-b)² = 0.16(140+I). */
    rheobase: 4,
    /** g_total·dt máximo por subpaso; RK4 explícito es estable hasta ≈ 2.785. */
    maxGdt: 1,
  },
  synapse: {
    Ee: 0,
    Ei: -70,
    tauE: 5, // [E]
    tauI: 10, // [E]
  },
  background: {
    // Ornstein-Uhlenbeck, mV/ms [C]
    muE: 2.6,
    sdE: 2.6,
    muI: 1.6,
    sdI: 2.2,
    tau: 5,
  },
  storm: {
    enabled: true,
    start: 2000,
    duration: 3000,
    /** Multiplica la corriente GABA al evaluarla; el estado g_i no se toca. [C] */
    inhibition: 0.35,
    /** Multiplica el incremento E->E al llegar cada spike. [C] */
    excitation: 1.6,
  },
  chr2: {
    E: 0, // [W]
    g: 2, // [C] ms⁻¹
    gamma: 0.1, // [W]
    eps1: 0.8535, // [W]
    eps2: 0.14, // [W]
    /** m². [W] usa 12e-20, aumentado para ajustar Iss/Ip; otros autores usan 1.2e-20. */
    sigmaRet: 12e-20,
    lambda: 470e-9, // [W] m
    hc: 1.986446e-25, // [W] J·m
    wLoss: 1.3, // [W]
    tauP: 1.3, // [W] ms
    /** θ = 100·I: se interpreta como la conversión de mW/mm² a mW/cm². */
    mm2ToCm2: 100,
    s0Slope: 120, // [W]
    s0Threshold: 0.1, // [W] mW/cm² según esa interpretación
    Gd1Base: 0.075, // [W]
    Gd1Amp: 0.043, // [W]
    Gd1Vh: 20, // [W]
    Gd1Vs: -20, // [W]
    Gd2: 0.05, // [W]
    /** [W] imprime 4.34587e+5 ms⁻¹, imposible; se interpreta como e-5 (≈ 5 s a -70 mV). */
    Gr0: 4.34587e-5,
    GrSlope: 0.0211539274, // [W]
    e12d: 0.011, // [W]
    e12c: 0.005, // [W]
    e21d: 0.008, // [W]
    e21c: 0.004, // [W]
    eRef: 0.024, // [W] mW/mm²
    rectV0: 40, // [W] columna "used by others"
    rectV1: 15, // [W] ídem
  },
  amber: {
    // Bomba hiperpolarizante fenomenológica, ~590 nm [C]
    I50: 0.3,
    tau: 4,
    Jmax: 30,
  },
  optics: {
    fiberRadius: 0.1, // [E] mm
    NA: 0.37, // [E]
    nTissue: 1.36, // [E]
    /** mm⁻¹ [E] recordado de Aravanis et al. 2007, sin confirmar con el texto original. */
    scatter: 11.2,
    tipGap: 0.05, // [C] mm entre la punta y la cara superior del parche
    /** I(t) es la irradiancia MEDIA en la punta, P/(π·r_f²). */
    Imax: 15, // [C] mW/mm²
  },
  thermal: {
    tau: 2000, // [C] ms
    /** °C por mW/mm². La didáctica exagera ~5x la cota física por conducción. [C] */
    kappa: { didactic: 0.12, physical: 0.023 },
    warn: 1.0,
    max: 1.5,
  },
  observables: {
    tauLfp: 10,
    tauRate: 100,
    tauR: 30,
    /** spikes más próximos que esto son una sola ráfaga */
    burstGap: 10,
    isiAlpha: 0.3,
    /** una neurona se excluye si calla más de min(Tmax, max(3·ISI, Tsilence)) */
    silenceFactor: 3,
    Tsilence: 150,
    Tmax: 1000,
    /** participación mínima (fracción de E) para dar crédito completo a R */
    minActiveFrac: 0.15,
    /** recorte de v para χ: evita que la altura arbitraria del spike domine la varianza */
    chiClip: { lo: -90, hi: -40 },
  },
  control: {
    /** consigna de los controladores; por debajo de Rcrisis para dejar margen */
    Rref: 0.25,
    open: { freq: 20, width: 5, irradiance: 8 },
    pid: { Kp: 15, Ki: 150, Kd: 0.5, tauD: 30, tauAw: 100 }, // Ki en s⁻¹, Kd en s
    mpc: {
      horizon: 30,
      iterations: 25,
      wR: 1,
      wU: 0.01,
      wDu: 2,
      wT: 0.2,
      disturbanceGain: 1,
      reduced: IDENTIFIED as Record<OpsinKind, ReducedParams>,
    },
  },
  metrics: {
    duration: 7000,
    /** umbral fijo que define la crisis; no depende de la consigna */
    Rcrisis: 0.35,
    /** tiempo sostenido bajo Rcrisis para considerar suprimida la crisis, ms */
    sustain: 300,
  },
};

export type Params = typeof PARAMS;
export const cloneParams = (): Params => structuredClone(PARAMS);
