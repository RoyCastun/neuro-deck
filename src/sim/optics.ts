import type { Params } from './params.ts';
import type { Network } from './network.ts';
import { ChR2 } from './opsins.ts';

/**
 * Transmisión relativa a la irradiancia media en la punta, I(t) = P/(π·r_f²).
 * z: distancia axial a la punta (mm), r: distancia al eje (mm).
 *
 * En el eje se toma esa media. Un haz gaussiano que conservara la potencia tendría en
 * el eje hasta 2 veces la media: el modelo es conservador en ese factor.
 */
export function transmission(z: number, r: number, o: Params['optics']): number {
  const zz = Math.max(0, z);
  const rho = o.fiberRadius * Math.sqrt((o.nTissue / o.NA) ** 2 - 1);
  const axial = rho ** 2 / ((o.scatter * zz + 1) * (zz + rho) ** 2);
  const w = beamRadius(zz, o);
  return axial * Math.exp((-2 * r * r) / (w * w));
}

export function beamRadius(z: number, o: Params['optics']): number {
  return o.fiberRadius + z * Math.tan(Math.asin(o.NA / o.nTissue));
}

export function transmissionMap(net: Network, o: Params['optics']): Float64Array {
  const T = new Float64Array(net.n);
  for (let i = 0; i < net.n; i++) {
    const r = Math.hypot(net.pos[3 * i]!, net.pos[3 * i + 1]!);
    T[i] = transmission(net.pos[3 * i + 2]! + o.tipGap, r, o);
  }
  return T;
}

/** Corriente (mV/ms) de la opsina tras 200 ms de luz constante, a v = v0. */
export function sustainedCurrent(I: number, kind: 'chr2_pv' | 'amber_e', p: Params): number {
  const v = p.neuron.v0;
  if (kind === 'amber_e') return (-p.amber.Jmax * I) / (I + p.amber.I50);
  const ch = new ChR2(1, p.chr2);
  for (let t = 0; t < 200; t += p.time.dt) ch.step(0, I, v, p.time.dt);
  return ch.conductance(0, v) * (p.chr2.E - v);
}

export interface Coverage {
  /** irradiancia local (mW/mm²) cuya corriente sostenida iguala la reobase */
  threshold: number;
  /** fracción de la población diana por encima del umbral con I = Imax */
  fraction: number;
  medianAtMax: number;
}

/** Fracción de la población diana que recibe luz útil a potencia máxima. */
export function opticalCoverage(
  net: Network,
  T: Float64Array,
  kind: 'chr2_pv' | 'amber_e',
  p: Params,
): Coverage {
  let lo = 0;
  let hi = 100;
  if (Math.abs(sustainedCurrent(hi, kind, p)) < p.neuron.rheobase) lo = Infinity;
  for (let k = 0; k < 40 && Number.isFinite(lo); k++) {
    const mid = (lo + hi) / 2;
    if (Math.abs(sustainedCurrent(mid, kind, p)) < p.neuron.rheobase) lo = mid;
    else hi = mid;
  }
  const threshold = Number.isFinite(lo) ? hi : Infinity;
  const local = Array.from(kind === 'chr2_pv' ? T.subarray(net.nE) : T.subarray(0, net.nE))
    .map((x) => x * p.optics.Imax)
    .sort((a, b) => a - b);
  return {
    threshold,
    fraction: local.filter((x) => x >= threshold).length / local.length,
    medianAtMax: local[local.length >> 1]!,
  };
}
