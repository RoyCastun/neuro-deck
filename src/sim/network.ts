import type { Params } from './params.ts';
import { Rng } from './rng.ts';

export interface Network {
  n: number;
  nE: number;
  /** x, y laterales centrados en la fibra; z = profundidad bajo la cara superior (mm) */
  pos: Float64Array;
  /** CSR por neurona presináptica */
  offsets: Uint32Array;
  targets: Uint16Array;
  weights: Float64Array;
}

/** Las neuronas [0, nE) son excitatorias (RS) y [nE, n) inhibitorias (FS). */
export function buildNetwork(p: Params, seed: number): Network {
  const c = p.network;
  const n = c.n;
  const nE = Math.round(n * c.fracE);
  const rng = new Rng(seed, 1);
  const pos = new Float64Array(3 * n);
  for (let i = 0; i < n; i++) {
    for (let attempt = 0; attempt < 50; attempt++) {
      const x = (rng.next() - 0.5) * c.size.x;
      const y = (rng.next() - 0.5) * c.size.y;
      const z = rng.next() * c.size.depth;
      pos.set([x, y, z], 3 * i);
      let ok = true;
      for (let j = 0; j < i && ok; j++) ok = distance2(pos, i, j) >= c.minDistance ** 2;
      if (ok) break;
    }
  }

  const offsets = new Uint32Array(n + 1);
  const targets: number[] = [];
  const raw: number[] = [];
  const s2 = 2 * c.sigmaLocal ** 2;
  const count = [0, 0, 0, 0]; // aristas EE, EI, IE, II
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      if (i === j) continue;
      const prob = c.pLocal * Math.exp(-distance2(pos, i, j) / s2) + c.pRandom;
      if (rng.next() >= prob) continue;
      targets.push(j);
      raw.push(1 + c.weightJitter * (2 * rng.next() - 1));
      count[kind(i, j, nE)]!++;
    }
    offsets[i + 1] = targets.length;
  }
  // Reparte el peso total entre las entradas medias: la dinámica no depende de n.
  const total = [c.wEE, c.wEI, c.wIE, c.wII];
  const post = [nE, n - nE, nE, n - nE];
  const weights = new Float64Array(raw.length);
  for (let i = 0; i < n; i++) {
    for (let e = offsets[i]!; e < offsets[i + 1]!; e++) {
      const k = kind(i, targets[e]!, nE);
      weights[e] = (raw[e]! * total[k]! * post[k]!) / Math.max(1, count[k]!);
    }
  }
  return { n, nE, pos, offsets, targets: Uint16Array.from(targets), weights };
}

const kind = (pre: number, post: number, nE: number) => (pre < nE ? 0 : 2) + (post < nE ? 0 : 1);

function distance2(pos: Float64Array, i: number, j: number): number {
  const dx = pos[3 * i]! - pos[3 * j]!;
  const dy = pos[3 * i + 1]! - pos[3 * j + 1]!;
  const dz = pos[3 * i + 2]! - pos[3 * j + 2]!;
  return dx * dx + dy * dy + dz * dz;
}
