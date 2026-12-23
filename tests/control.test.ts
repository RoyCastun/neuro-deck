import { describe, expect, it } from 'vitest';
import { OpenLoopController, PidController } from '../src/sim/control/basic.ts';
import { MpcController, MpcProblem, reducedStep } from '../src/sim/control/mpc.ts';
import { cloneParams, type OpsinKind } from '../src/sim/params.ts';
import { Rng } from '../src/sim/rng.ts';

const p = cloneParams();
const kappa = p.thermal.kappa.didactic;
const { Imax } = p.optics;

function problem(opsin: OpsinKind = 'chr2_pv', th = 0.2): MpcProblem {
  const q = new MpcProblem(p, p.control.mpc.reduced[opsin], kappa);
  q.s0 = { a: 0.1, h: 0.8, r: 0.6, th };
  q.d = 0.7;
  q.uPrev = 4;
  return q;
}

describe('PID', () => {
  it('no acumula integral negativa en reposo ni enciende la luz', () => {
    const c = new PidController(p);
    for (let k = 0; k < 2000; k++) expect(c.compute({ t: 10 * k, R: 0.05, dT: 0, uApplied: 0 })).toBe(0);
    expect(c.integral).toBe(0);
    expect(c.compute({ t: 0, R: 0.6, dT: 0, uApplied: 0 })).toBeGreaterThan(1);
  });

  it('el anti-windup limita la integral cuando el supervisor recorta la luz', () => {
    const run = (applied: (u: number) => number) => {
      const c = new PidController(p);
      let u = 0;
      for (let k = 0; k < 1000; k++) u = c.compute({ t: 10 * k, R: 0.9, dT: 0, uApplied: applied(u) });
      return c.integral;
    };
    expect(run((u) => Math.min(u, 3))).toBeLessThan(0.1 * run((u) => u));
  });
});

it('Open-Loop respeta frecuencia y ancho de pulso', () => {
  const c = new OpenLoopController(p);
  const { freq, width, irradiance } = p.control.open;
  let on = 0;
  const N = 1000 / p.time.dt;
  for (let k = 0; k < N; k++) if (c.compute({ t: k * p.time.dt, R: 1, dT: 0, uApplied: 0 }) === irradiance) on++;
  expect(on / N).toBeCloseTo((freq * width) / 1000, 6);
});

describe('MPC', () => {
  it('gradiente adjunto = diferencias finitas centradas en el interior', () => {
    const rng = new Rng(11);
    for (const opsin of ['chr2_pv', 'amber_e'] as const) {
      for (const th of [0.2, 1.2]) { // sin y con penalización térmica activa
        const q = problem(opsin, th);
        const u = Float64Array.from({ length: q.H }, () => 1 + (Imax - 2) * rng.next());
        const g = new Float64Array(q.H);
        q.gradient(u, g);
        const e = 1e-4;
        for (let k = 0; k < q.H; k++) {
          const a = u.slice(); a[k]! += e;
          const b = u.slice(); b[k]! -= e;
          const fd = (q.cost(a) - q.cost(b)) / (2 * e);
          expect(Math.abs(g[k]! - fd)).toBeLessThan(1e-7 + 1e-4 * Math.abs(fd));
        }
      }
    }
  });

  it('la solución cumple 0 ≤ u ≤ Imax y θ ≤ θmax en todo el horizonte', () => {
    for (const th of [0, 1.2, 1.49, 1.5]) {
      const q = problem('chr2_pv', th);
      q.d = 1;
      const { u } = q.solve(new Float64Array(q.H).fill(Imax));
      let s = q.s0;
      for (const x of u) {
        expect(x >= 0 && x <= Imax).toBe(true);
        s = reducedStep(s, x, q.d, p.time.controlPeriod, p.control.mpc.reduced.chr2_pv, kappa, p.thermal.tau);
        expect(s.th).toBeLessThanOrEqual(p.thermal.max + 1e-9);
      }
    }
  });

  it('no es peor que no actuar ni que la luz máxima factible', () => {
    const q = problem();
    const zero = new Float64Array(q.H);
    const full = new Float64Array(q.H).fill(Imax);
    q.makeFeasible(full);
    const { J } = q.solve(zero.slice());
    expect(J).toBeLessThanOrEqual(q.cost(zero));
    expect(J).toBeLessThanOrEqual(q.cost(full));
  });

  it('Δu_0 se mide desde la irradiancia realmente aplicada', () => {
    const q = problem();
    const u = new Float64Array(q.H).fill(6);
    q.uPrev = 6;
    const smooth = q.cost(u);
    q.uPrev = 0;
    expect(q.cost(u) - smooth).toBeCloseTo(p.control.mpc.wDu * (6 / Imax) ** 2, 10);
  });

  it('en reposo no gasta luz', () => {
    const c = new MpcController(p, 'chr2_pv', kappa);
    let u = 0;
    for (let k = 0; k < 50; k++) u = c.compute({ t: 10 * k, R: 0.1, dT: 0, uApplied: u });
    expect(u).toBeLessThan(1e-6);
  });

  it('usa parámetros reducidos distintos para cada opsina', () => {
    const { chr2_pv, amber_e } = p.control.mpc.reduced;
    expect(chr2_pv).not.toEqual(amber_e);
    expect(amber_e.beta).toBe(0);
  });
});
