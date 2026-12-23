import { describe, expect, it } from 'vitest';
import { makeConfig, MODES } from '../src/sim/experiment.ts';
import { cloneParams, PARAMS, type Mode } from '../src/sim/params.ts';
import { Simulation } from '../src/sim/simulation.ts';

function hash(sim: Simulation): string {
  const h = [sim.R, sim.lfp, sim.energy, sim.dT];
  return JSON.stringify([h, Array.from(sim.v), Array.from(sim.gi), Array.from(sim.chr2.s)]);
}

describe('simulación completa', () => {
  it.each(MODES)('misma semilla, mismos bits (%s)', (mode) => {
    const run = (seed: number, clock?: () => number) => {
      const p = cloneParams();
      p.storm.start = 300;
      const s = new Simulation(makeConfig(mode, seed, 'chr2_pv', 'didactic', p), clock);
      while (s.t < 1200) s.step();
      return hash(s);
    };
    const a = run(42);
    expect(run(42, () => performance.now())).toBe(a); // medir latencia no altera nada
    expect(run(43)).not.toBe(a);
  });

  it('causalidad: una tormenta futura no cambia el pasado', () => {
    const run = (start: number) => {
      const p = cloneParams();
      p.storm.start = start;
      const s = new Simulation(makeConfig('mpc', 5, 'chr2_pv', 'didactic', p));
      while (s.t < 800) s.step();
      return hash(s);
    };
    expect(run(800)).toBe(run(50_000));
  });

  it('60 s con tormenta máxima: finito y dentro de límites', () => {
    const p = cloneParams();
    Object.assign(p.storm, { start: 200, duration: 1e6, inhibition: 0, excitation: 3 });
    const s = new Simulation(makeConfig('pid', 7, 'chr2_pv', 'didactic', p));
    while (s.t < 60_000) {
      s.step();
      if (!(s.R >= 0 && s.R <= 1 && s.I >= 0 && s.I <= p.optics.Imax && s.dT >= 0 && s.dT <= p.thermal.max)) {
        throw new Error(`fuera de límites en t = ${s.t}: R ${s.R}, I ${s.I}, ΔT ${s.dT}`);
      }
      if (s.steps % 400 === 0) expect(s.isFinite()).toBe(true);
    }
  });

  it('energía: 10 mW/mm² durante 100 ms = 1 mJ/mm²', () => {
    const s = new Simulation(makeConfig('off', 1));
    s.override = () => 10;
    while (s.t < 100) s.step();
    expect(s.energy).toBeCloseTo(1, 9);
  });

  it('régimen basal fisiológico sin control ni tormenta', () => {
    const { rE, rI, R } = quiet('off');
    expect(rE).toBeGreaterThan(2);
    expect(rE).toBeLessThan(8);
    expect(rI).toBeGreaterThan(5);
    expect(rI).toBeLessThan(25);
    expect(R).toBeLessThan(0.3);
  });

  it('en reposo, el lazo cerrado usa poca luz y no altera la tasa E', () => {
    const off = quiet('off');
    for (const mode of ['pid', 'mpc'] as Mode[]) {
      const q = quiet(mode);
      console.log(`reposo ${mode}: irradiancia media ${q.meanI.toFixed(2)} mW/mm², tasa E ${q.rE.toFixed(1)} Hz`);
      expect(q.meanI).toBeLessThan(0.1 * PARAMS.optics.Imax);
      expect(Math.abs(q.rE - off.rE) / off.rE).toBeLessThan(0.25);
    }
  });
});

function quiet(mode: Mode) {
  const p = cloneParams();
  p.storm.enabled = false;
  const s = new Simulation(makeConfig(mode, 21, 'chr2_pv', 'didactic', p));
  let e = 0;
  let i = 0;
  let R = 0;
  const T = 4000;
  while (s.t < T) {
    s.step();
    R += (s.R * p.time.dt) / T;
    for (const k of s.spikes) if (k < s.net.nE) e++; else i++;
  }
  return {
    rE: (e * 1000) / s.net.nE / T, rI: (i * 1000) / (s.net.n - s.net.nE) / T, R, meanI: s.energy / (T / 1000),
  };
}
