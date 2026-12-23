import type { OpsinKind, Params, ReducedParams } from '../params.ts';
import type { Controller, ControlInput } from './Controller.ts';

/** Estado del modelo reducido: opsina abierta a, disponibilidad h, sincronía r, ΔT th. */
export interface ReducedState {
  a: number;
  h: number;
  r: number;
  th: number;
}

/**
 * Un paso (dt ms) con esquema implícito por variable: mantiene a, h, r en [0, 1].
 *   da/dt = (φ(u)h - a)/τa      dh/dt = (1 - h)/τrec - βφ(u)h
 *   dr/dt = (d - r)/τr - b·a·r  dth/dt = (κu - th)/τT        φ(u) = u/(u + Is)
 */
export function reducedStep(
  s: ReducedState, u: number, d: number, dt: number, m: ReducedParams, kappa: number, tauT: number,
): ReducedState {
  const phi = u / (u + m.Is);
  const lam = 1 - Math.exp(-dt / m.tauA);
  const al = Math.exp(-dt / tauT);
  const a = s.a + lam * (phi * s.h - s.a);
  const h = (s.h + dt / m.tauRec) / (1 + dt / m.tauRec + dt * m.beta * phi);
  const r = (s.r + (dt * d) / m.tauR) / (1 + dt / m.tauR + dt * m.b * a);
  return { a, h, r, th: s.th * al + kappa * (1 - al) * u };
}

/** Problema de control óptimo de horizonte finito. Irradiancias en mW/mm². */
export class MpcProblem {
  s0: ReducedState = { a: 0, h: 1, r: 0, th: 0 };
  d = 0;
  /** última irradiancia aplicada tras el supervisor: referencia de Δu_0 */
  uPrev = 0;
  private readonly p: Params;
  private readonly m: ReducedParams;
  private readonly kappa: number;
  readonly H: number;
  // Trayectorias guardadas para el adjunto.
  private readonly a: Float64Array;
  private readonly h: Float64Array;
  private readonly r: Float64Array;
  private readonly th: Float64Array;

  constructor(p: Params, m: ReducedParams, kappa: number) {
    this.p = p;
    this.m = m;
    this.kappa = kappa;
    this.H = Math.max(1, Math.round(p.control.mpc.horizon));
    this.a = new Float64Array(this.H + 1);
    this.h = new Float64Array(this.H + 1);
    this.r = new Float64Array(this.H + 1);
    this.th = new Float64Array(this.H + 1);
  }

  cost(u: Float64Array): number {
    const { p, H } = this;
    const w = p.control.mpc;
    const span = p.thermal.max - p.thermal.warn;
    let s = this.s0;
    let J = 0;
    let prev = this.uPrev;
    this.a[0] = s.a;
    this.h[0] = s.h;
    this.r[0] = s.r;
    this.th[0] = s.th;
    for (let k = 0; k < H; k++) {
      const uk = u[k]!;
      s = reducedStep(s, uk, this.d, p.time.controlPeriod, this.m, this.kappa, p.thermal.tau);
      this.a[k + 1] = s.a;
      this.h[k + 1] = s.h;
      this.r[k + 1] = s.r;
      this.th[k + 1] = s.th;
      const ex = Math.max(0, s.r - p.control.Rref);
      const hot = Math.max(0, (s.th - p.thermal.warn) / span);
      const un = uk / p.optics.Imax;
      const du = (uk - prev) / p.optics.Imax;
      J += w.wR * ex * ex + w.wU * un * un + w.wDu * du * du + w.wT * hot * hot;
      prev = uk;
    }
    return J;
  }

  /** Gradiente exacto dJ/du por barrido adjunto. Llama antes a cost(u). */
  gradient(u: Float64Array, g: Float64Array): number {
    const J = this.cost(u);
    const { p, m, H, kappa } = this;
    const w = p.control.mpc;
    const dt = p.time.controlPeriod;
    const Imax = p.optics.Imax;
    const span = p.thermal.max - p.thermal.warn;
    const lam = 1 - Math.exp(-dt / m.tauA);
    const al = Math.exp(-dt / p.thermal.tau);
    let la = 0;
    let lh = 0;
    let lr = 0;
    let lt = 0;
    for (let k = H - 1; k >= 0; k--) {
      lr += 2 * w.wR * Math.max(0, this.r[k + 1]! - p.control.Rref);
      lt += (2 * w.wT * Math.max(0, (this.th[k + 1]! - p.thermal.warn) / span)) / span;
      const uk = u[k]!;
      const phi = uk / (uk + m.Is);
      const dphi = m.Is / (uk + m.Is) ** 2;
      const Dr = 1 + dt / m.tauR + dt * m.b * this.a[k + 1]!;
      const Dh = 1 + dt / m.tauRec + dt * m.beta * phi;
      const laNext = la - (lr * this.r[k + 1]! * dt * m.b) / Dr;
      const prev = k > 0 ? u[k - 1]! : this.uPrev;
      let dJ = (2 * w.wU * uk + 2 * w.wDu * (uk - prev)) / Imax ** 2;
      if (k < H - 1) dJ -= (2 * w.wDu * (u[k + 1]! - uk)) / Imax ** 2;
      dJ += laNext * lam * dphi * this.h[k]!;
      dJ -= (lh * this.h[k + 1]! * dt * m.beta * dphi) / Dh;
      dJ += lt * kappa * (1 - al);
      g[k] = dJ;
      lh = lh / Dh + laNext * lam * phi;
      la = laNext * (1 - lam);
      lr /= Dr;
      lt *= al;
    }
    return J;
  }

  /**
   * Lleva u al conjunto factible recorriendo el horizonte hacia adelante:
   *   0 ≤ u_k ≤ min(Imax, (θmax - αθ_k)/(κ(1-α))),  θ_{k+1} = αθ_k + κ(1-α)u_k.
   * El acoplamiento entre pasos queda resuelto porque θ_k ya incluye los u previos
   * recortados. Es una retracción factible, no la proyección euclídea; el descenso lo
   * garantiza la búsqueda lineal de solve().
   */
  makeFeasible(u: Float64Array): void {
    const { p, kappa } = this;
    const al = Math.exp(-p.time.controlPeriod / p.thermal.tau);
    const q = kappa * (1 - al);
    let th = this.s0.th;
    for (let k = 0; k < this.H; k++) {
      const cap = Math.max(0, (p.thermal.max - al * th) / q);
      u[k] = Math.min(p.optics.Imax, cap, Math.max(0, u[k]!));
      th = al * th + q * u[k]!;
    }
  }

  /** Gradiente con retracción y descenso monótono, desde un arranque dado. */
  descend(u: Float64Array): number {
    const { H, p } = this;
    const g = new Float64Array(H);
    const trial = new Float64Array(H);
    this.makeFeasible(u);
    let step = p.optics.Imax ** 2;
    let J = this.gradient(u, g);
    for (let it = 0; it < p.control.mpc.iterations; it++) {
      let accepted = false;
      for (let ls = 0; ls < 12; ls++) {
        let pred = 0;
        for (let k = 0; k < H; k++) trial[k] = u[k]! - step * g[k]!;
        this.makeFeasible(trial);
        for (let k = 0; k < H; k++) pred += g[k]! * (trial[k]! - u[k]!);
        const Jt = this.cost(trial);
        if (Jt < J + 1e-4 * Math.min(0, pred)) {
          accepted = true;
          break;
        }
        step *= 0.4;
      }
      if (!accepted) break;
      u.set(trial);
      J = this.gradient(u, g);
      step *= 2;
    }
    return J;
  }

  /** Tres arranques, porque φ(u) hace el problema no convexo. */
  solve(warm: Float64Array): { u: Float64Array; J: number } {
    const starts = [
      warm.slice(),
      new Float64Array(this.H),
      new Float64Array(this.H).fill(this.p.optics.Imax),
    ];
    let best = { u: starts[0]!, J: Infinity };
    for (const u of starts) {
      const J = this.descend(u);
      if (J < best.J) best = { u, J };
    }
    return best;
  }
}

export class MpcController implements Controller {
  readonly period: number;
  readonly problem: MpcProblem;
  private readonly p: Params;
  private readonly m: ReducedParams;
  private readonly kappa: number;
  private plan: Float64Array;
  private state: ReducedState = { a: 0, h: 1, r: 0, th: 0 };
  private first = true;
  d = 0;

  constructor(p: Params, opsin: OpsinKind, kappa: number) {
    this.period = p.time.controlPeriod;
    this.p = p;
    this.m = p.control.mpc.reduced[opsin];
    this.kappa = kappa;
    this.problem = new MpcProblem(p, this.m, kappa);
    this.plan = new Float64Array(this.problem.H);
  }

  compute({ R, dT, uApplied }: ControlInput): number {
    if (this.first) {
      this.d = R;
      this.first = false;
    } else {
      // Observador: la luz aplicada mueve a y h; la innovación en r corrige d.
      const pred = reducedStep(
        this.state, uApplied, this.d, this.period, this.m, this.kappa, this.p.thermal.tau);
      const L = this.p.control.mpc.disturbanceGain;
      this.d = Math.min(1, Math.max(0, this.d + L * (R - pred.r)));
      this.state = pred;
    }
    this.state = { ...this.state, r: R, th: dT };
    const q = this.problem;
    q.s0 = this.state;
    q.d = this.d;
    q.uPrev = uApplied;
    this.plan.copyWithin(0, 1);
    this.plan = q.solve(this.plan).u;
    return this.plan[0]!;
  }
}
