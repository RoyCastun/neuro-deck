import type { Params } from './params.ts';

/**
 * Parámetro de orden de Kuramoto causal, sin sesgo por tamaño finito.
 * phases: fases (rad) de las n neuronas activas.
 */
export function kuramoto(phases: ArrayLike<number>, n: number): number {
  if (n < 2) return 0;
  let c = 0;
  let s = 0;
  for (let i = 0; i < n; i++) {
    c += Math.cos(phases[i]!);
    s += Math.sin(phases[i]!);
  }
  const r2 = (c * c + s * s) / (n * n);
  return Math.sqrt(Math.min(1, Math.max(0, (n * r2 - 1) / (n - 1))));
}

/** Fase entre eventos (spike aislado o inicio de ráfaga) usando solo el pasado. */
export class PhaseTracker {
  private readonly last: Float64Array; // último spike
  private readonly event: Float64Array; // inicio del último evento
  private readonly isi: Float64Array; // intervalo medio entre eventos; 0 = desconocido
  private readonly phases: Float64Array;
  private readonly o: Params['observables'];
  active = 0;

  constructor(n: number, o: Params['observables']) {
    this.last = new Float64Array(n).fill(-Infinity);
    this.event = new Float64Array(n).fill(-Infinity);
    this.isi = new Float64Array(n);
    this.phases = new Float64Array(n);
    this.o = o;
  }

  spike(i: number, t: number): void {
    const { o } = this;
    if (t - this.last[i]! >= o.burstGap) {
      const gap = t - this.event[i]!;
      if (gap <= o.Tmax) {
        const old = this.isi[i]!;
        this.isi[i] = old === 0 ? gap : old + o.isiAlpha * (gap - old);
      } else {
        this.isi[i] = 0; // silencio largo: se vuelve a estimar desde cero
      }
      this.event[i] = t;
    }
    this.last[i] = t;
  }

  order(t: number): number {
    const { o, isi } = this;
    let k = 0;
    for (let i = 0; i < isi.length; i++) {
      const T = isi[i]!;
      if (T === 0) continue;
      const since = t - this.event[i]!;
      if (since > Math.min(o.Tmax, Math.max(o.silenceFactor * T, o.Tsilence))) continue;
      // La fase sigue girando en vez de saturar: nadie se acumula en 2π ≡ 0.
      this.phases[k++] = (2 * Math.PI * since) / T;
    }
    this.active = k;
    const participation = Math.min(1, k / (o.minActiveFrac * isi.length));
    return kuramoto(this.phases, k) * participation;
  }
}

/**
 * χ de Golomb sobre voltaje recortado: χ² = Var_t(⟨v⟩) / ⟨Var_t(v_i)⟩.
 * Es independiente de Kuramoto y ningún controlador la ve.
 */
export class GolombChi {
  private readonly sum: Float64Array;
  private readonly sq: Float64Array;
  private m = 0;
  private mSq = 0;
  private count = 0;
  private readonly clip: { lo: number; hi: number };

  constructor(n: number, clip: { lo: number; hi: number }) {
    this.sum = new Float64Array(n);
    this.sq = new Float64Array(n);
    this.clip = clip;
  }

  add(v: Float64Array): void {
    const n = this.sum.length;
    let mean = 0;
    for (let i = 0; i < n; i++) {
      const x = Math.min(this.clip.hi, Math.max(this.clip.lo, v[i]!));
      this.sum[i]! += x;
      this.sq[i]! += x * x;
      mean += x;
    }
    mean /= n;
    this.m += mean;
    this.mSq += mean * mean;
    this.count++;
  }

  value(): number {
    if (this.count < 2) return 0;
    const c = this.count;
    const pop = this.mSq / c - (this.m / c) ** 2;
    let ind = 0;
    for (let i = 0; i < this.sum.length; i++) ind += this.sq[i]! / c - (this.sum[i]! / c) ** 2;
    ind /= this.sum.length;
    return ind > 1e-12 ? Math.sqrt(Math.min(1, Math.max(0, pop / ind))) : 0;
  }
}
