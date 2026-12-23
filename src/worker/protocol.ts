import type { Metrics } from '../sim/experiment.ts';
import type { Mode, OpsinKind, Params, ThermalScale } from '../sim/params.ts';

export interface RunConfig {
  seed: number;
  mode: Mode;
  opsin: OpsinKind;
  thermalScale: ThermalScale;
  storm: boolean;
  control: Params['control'];
}

export type ToSim =
  | { type: 'init'; config: RunConfig }
  | { type: 'update'; config: RunConfig }
  | { type: 'play'; playing: boolean; speed: number }
  | { type: 'storm' }
  | { type: 'export' }
  | { type: 'recycle'; buffer: ArrayBuffer };

export interface Topology {
  n: number;
  nE: number;
  pos: Float32Array;
  /** pares (pre, post) de una muestra de aristas para dibujar */
  edges: Uint16Array;
  coverage: { threshold: number; fraction: number };
}

export type FromSim =
  | { type: 'ready'; epoch: number; topology: Topology }
  | { type: 'snap'; epoch: number; buffer: ArrayBuffer }
  | { type: 'export'; config: RunConfig; samples: Float32Array; truncated: boolean };

export type ToBench = { opsin: OpsinKind; thermalScale: ThermalScale; seed: number; control: Params['control'] };
export type FromBench = { metrics: Metrics; done: boolean };

// ---- Disposición del snapshot (Float32Array) ----
export const H = {
  samples: 0, spikes: 1, t: 2, I: 3, dT: 4, R: 5, lfp: 6, rateE: 7, rateI: 8,
  energy: 9, latency: 10, storm: 11, rate: 12, size: 13,
} as const;
/** t, LFP, R, I media, ΔT, tasa E, tasa I, energía */
export const SAMPLE_FIELDS = ['t_ms', 'lfp_ua', 'R', 'I_mW_mm2', 'dT_C', 'rateE_Hz', 'rateI_Hz', 'energy_mJ_mm2'] as const;
export const SF = SAMPLE_FIELDS.length;
export const MAX_SAMPLES = 32;
export const MAX_SPIKES = 2048;

export const offsets = (n: number) => {
  const samples = H.size + n;
  const spikes = samples + MAX_SAMPLES * SF;
  return { v: H.size, samples, spikes, total: spikes + 2 * MAX_SPIKES };
};
