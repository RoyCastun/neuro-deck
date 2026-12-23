import type { Params } from './params.ts';

export interface CellType {
  a: number;
  b: number;
  c: number;
  d: number;
}

/**
 * Avanza una neurona `dt` ms con RK4. La corriente es J - G·v, con J y G constantes
 * durante el paso: I_syn = Σ g·(E - v) = Σ gE - v·Σ g (positivo = despolarizante).
 * Escribe v y u; devuelve la fracción del paso en que disparó, o -1.
 */
export function stepNeuron(
  v: Float64Array,
  u: Float64Array,
  i: number,
  cell: CellType,
  J: number,
  G: number,
  dt: number,
  np: Params['neuron'],
): number {
  const { a, b } = cell;
  const peak = np.vPeak;
  // Estabilidad de RK4: la parte rígida es G·dt; se subdivide si supera maxGdt.
  const m = Math.max(1, Math.ceil((G * dt) / np.maxGdt));
  const h = dt / m;
  let x = v[i]!;
  let w = u[i]!;
  let spike = -1;
  for (let s = 0; s < m; s++) {
    const x0 = x;
    const k1 = 0.04 * x * x + 5 * x + 140 - w + J - G * x;
    const l1 = a * (b * x - w);
    // Cada subetapa se acota al pico: el término v² no puede desbordar.
    const x2 = Math.min(peak, x + 0.5 * h * k1);
    const w2 = w + 0.5 * h * l1;
    const k2 = 0.04 * x2 * x2 + 5 * x2 + 140 - w2 + J - G * x2;
    const l2 = a * (b * x2 - w2);
    const x3 = Math.min(peak, x + 0.5 * h * k2);
    const w3 = w + 0.5 * h * l2;
    const k3 = 0.04 * x3 * x3 + 5 * x3 + 140 - w3 + J - G * x3;
    const l3 = a * (b * x3 - w3);
    const x4 = Math.min(peak, x + h * k3);
    const w4 = w + h * l3;
    const k4 = 0.04 * x4 * x4 + 5 * x4 + 140 - w4 + J - G * x4;
    const l4 = a * (b * x4 - w4);
    x += (h / 6) * (k1 + 2 * k2 + 2 * k3 + k4);
    w += (h / 6) * (l1 + 2 * l2 + 2 * l3 + l4);
    if (x >= peak) {
      if (spike < 0) spike = (s + (peak - x0) / Math.max(1e-12, x - x0)) / m;
      x = cell.c;
      w += cell.d;
    } else if (x < np.vFloor) {
      x = np.vFloor;
    }
  }
  v[i] = x;
  u[i] = w;
  return spike;
}
