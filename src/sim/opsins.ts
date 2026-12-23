import type { Params } from './params.ts';

type ChR2Params = Params['chr2'];

/** Fotones absorbidos por molécula y ms, desde primeros principios. I en mW/mm². */
export function photonRate(I: number, c: ChR2Params): number {
  const wattsPerM2 = I * 1e3; // 1 mW/mm² = 10³ W/m²
  return ((c.sigmaRet * wattsPerM2 * c.lambda) / c.hc / c.wLoss) * 1e-3; // s⁻¹ -> ms⁻¹
}

export function activationTarget(I: number, c: ChR2Params): number {
  return 0.5 * (1 + Math.tanh(c.s0Slope * (c.mm2ToCm2 * I - c.s0Threshold)));
}

/** Rectificación hacia adentro. Cerca de v = E usa Taylor para evitar 0/0. */
export function rectification(v: number, c: ChR2Params): number {
  const x = v - c.E;
  if (Math.abs(x) < 1e-6) return (c.rectV1 / c.rectV0) * (1 - x / (2 * c.rectV0));
  return (1 - Math.exp(-x / c.rectV0)) / (x / c.rectV1);
}

/** Conductancia efectiva (ms⁻¹); la corriente es g·(E - v). */
export function chr2Conductance(O1: number, O2: number, v: number, c: ChR2Params): number {
  return c.g * (O1 + c.gamma * O2) * rectification(v, c);
}

/** Población de ChR2: 5 valores por célula, [C1, O1, O2, C2, p]. */
export class ChR2 {
  readonly s: Float64Array;
  readonly n: number;
  private readonly c: ChR2Params;

  constructor(n: number, c: ChR2Params) {
    this.n = n;
    this.c = c;
    this.s = new Float64Array(5 * n);
    for (let i = 0; i < n; i++) this.s[5 * i] = 1;
  }

  /** RK4. Las derivadas suman cero, así que C1+O1+O2+C2 se conserva salvo redondeo. */
  step(i: number, I: number, v: number, dt: number): void {
    const { c, s } = this;
    const o = 5 * i;
    const S0 = activationTarget(I, c);
    // p se resuelve exacto; las tasas usan su valor a mitad del paso.
    const pMid = S0 + (s[o + 4]! - S0) * Math.exp((-0.5 * dt) / c.tauP);
    s[o + 4] = S0 + (s[o + 4]! - S0) * Math.exp(-dt / c.tauP);
    const F = photonRate(I, c) * pMid;
    const k1 = c.eps1 * F;
    const k2 = c.eps2 * F;
    const ln = I > 0 ? Math.log(1 + I / c.eRef) : 0;
    const e12 = c.e12d + c.e12c * ln;
    const e21 = c.e21d + c.e21c * ln;
    const d1 = c.Gd1Base + c.Gd1Amp * Math.tanh((v + c.Gd1Vh) / c.Gd1Vs);
    const d2 = c.Gd2;
    const gr = c.Gr0 * Math.exp(-c.GrSlope * v);

    const C1 = s[o]!;
    const O1 = s[o + 1]!;
    const O2 = s[o + 2]!;
    const C2 = s[o + 3]!;
    let a = C1;
    let b = O1;
    let d = O2;
    let e = C2;
    let sa = 0;
    let sb = 0;
    let sd = 0;
    let se = 0;
    for (let k = 0; k < 4; k++) {
      const da = gr * e + d1 * b - k1 * a;
      const db = k1 * a - (d1 + e12) * b + e21 * d;
      const dd = k2 * e + e12 * b - (d2 + e21) * d;
      const de = d2 * d - (k2 + gr) * e;
      const w = k === 0 || k === 3 ? 1 : 2;
      sa += w * da;
      sb += w * db;
      sd += w * dd;
      se += w * de;
      const h = k === 2 ? dt : 0.5 * dt;
      a = C1 + h * da;
      b = O1 + h * db;
      d = O2 + h * dd;
      e = C2 + h * de;
    }
    s[o] = C1 + (dt / 6) * sa;
    s[o + 1] = O1 + (dt / 6) * sb;
    s[o + 2] = O2 + (dt / 6) * sd;
    s[o + 3] = C2 + (dt / 6) * se;
  }

  conductance(i: number, v: number): number {
    return chr2Conductance(this.s[5 * i + 1]!, this.s[5 * i + 2]!, v, this.c);
  }
}

/** Bomba hiperpolarizante ámbar: dq/dt = (I/(I+I50) - q)/τ; corriente = -Jmax·q. */
export class AmberPump {
  readonly q: Float64Array;
  private readonly c: Params['amber'];

  constructor(n: number, c: Params['amber']) {
    this.q = new Float64Array(n);
    this.c = c;
  }

  step(i: number, I: number, dt: number): void {
    const target = I / (I + this.c.I50);
    this.q[i] = target + (this.q[i]! - target) * Math.exp(-dt / this.c.tau);
  }

  current(i: number): number {
    return -this.c.Jmax * this.q[i]!;
  }
}
