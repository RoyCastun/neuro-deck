import { GolombChi } from './observables.ts';
import { opticalCoverage, type Coverage } from './optics.ts';
import { cloneParams, type Mode, type OpsinKind, type Params, type ThermalScale } from './params.ts';
import { Simulation, type SimConfig } from './simulation.ts';

export interface Metrics {
  mode: Mode;
  seed: number;
  /** sincronía media durante la crisis */
  meanR: number;
  /** χ de Golomb durante la crisis: medida independiente de R */
  chi: number;
  /** ms desde que R supera Rcrisis hasta quedar bajo él de forma sostenida.
   *  0 = nunca lo superó; null = no se suprimió */
  suppression: number | null;
  /** % del tiempo de crisis, tras la detección, con R sobre Rcrisis (incluye recaídas) */
  above: number;
  /** tasa E antes y durante la crisis, Hz */
  rateEBase: number;
  rateE: number;
  /** % de neuronas E sin ningún spike durante la crisis */
  silent: number;
  /** energía de toda la corrida, mJ/mm² */
  energy: number;
  /** energía entregada durante la crisis, mJ/mm² */
  energyCrisis: number;
  /** irradiancia media antes de la tormenta, mW/mm²: luz gastada sin necesidad */
  idleI: number;
  peakDT: number;
  latencyMean: number;
  maxGdt: number;
  finite: boolean;
  coverage: Coverage;
}

export const MODES: Mode[] = ['off', 'open', 'pid', 'mpc'];

export function makeConfig(
  mode: Mode, seed: number, opsin: OpsinKind = 'chr2_pv',
  thermalScale: ThermalScale = 'didactic', params: Params = cloneParams(),
): SimConfig {
  return { mode, seed, opsin, thermalScale, params };
}

/** Corre un protocolo completo con una tormenta programada y mide. */
export function runExperiment(cfg: SimConfig, clock?: () => number): Metrics {
  const sim = new Simulation(cfg, clock);
  const p = cfg.params;
  const { nE } = sim.net;
  const t0 = p.storm.start;
  const t1 = t0 + p.storm.duration;
  const chi = new GolombChi(nE, p.observables.chiClip);
  const count = new Uint32Array(nE);
  const total = Math.round(p.metrics.duration / p.time.dt);
  let base = 0;
  let idle = 0;
  let atEnd = 0;
  let sumR = 0;
  let nR = 0;
  let peak = 0;
  let lat = 0;
  let detected = -1;
  let below = -1;
  let suppressed = -1;
  let nAfter = 0;
  let nAbove = 0;
  for (let k = 0; k < total; k++) {
    const t = sim.t;
    sim.step();
    peak = Math.max(peak, sim.dT);
    lat += sim.latency;
    if (t < t0) idle = sim.energy;
    if (t < t1) atEnd = sim.energy;
    if (t >= t0 / 2 && t < t0) for (const i of sim.spikes) if (i < nE) base++;
    if (t < t0 || t >= t1) continue;
    for (const i of sim.spikes) if (i < nE) count[i]!++;
    chi.add(sim.v);
    sumR += sim.R;
    nR++;
    if (detected < 0 && sim.R > p.metrics.Rcrisis) detected = t;
    if (detected >= 0) {
      nAfter++;
      if (sim.R > p.metrics.Rcrisis) nAbove++;
    }
    if (detected >= 0 && suppressed < 0) {
      if (sim.R >= p.metrics.Rcrisis) below = -1;
      else if (below < 0) below = t;
      else if (t - below >= p.metrics.sustain) suppressed = below;
    }
  }
  const spikes = count.reduce((a, b) => a + b, 0);
  return {
    mode: cfg.mode,
    seed: cfg.seed,
    meanR: sumR / nR,
    chi: chi.value(),
    suppression: detected < 0 ? 0 : suppressed < 0 ? null : suppressed - detected,
    above: nAfter ? (100 * nAbove) / nAfter : 0,
    rateEBase: (base * 1000) / (nE * (t0 / 2)),
    rateE: (spikes * 1000) / (nE * p.storm.duration),
    silent: (100 * count.filter((c) => c === 0).length) / nE,
    energy: sim.energy,
    energyCrisis: atEnd - idle,
    idleI: idle / (t0 / 1000),
    peakDT: peak,
    latencyMean: lat / total,
    maxGdt: sim.maxGdt,
    finite: sim.isFinite(),
    coverage: opticalCoverage(sim.net, sim.T, cfg.opsin, p),
  };
}
