import { expect, it } from 'vitest';
import { makeConfig, MODES, runExperiment } from '../src/sim/experiment.ts';
import { PARAMS } from '../src/sim/params.ts';

/** Semillas ajenas a la calibración (9001+) y al benchmark (101+). */
const SEEDS = [501, 502, 503];

it('anti-fraude: PID y MPC reducen la sincronía frente a OFF en cada semilla', () => {
  for (const seed of SEEDS) {
    const r = Object.fromEntries(MODES.map((m) => [m, runExperiment(makeConfig(m, seed))])) as
      Record<(typeof MODES)[number], ReturnType<typeof runExperiment>>;
    for (const m of MODES) {
      console.log(`semilla ${seed} ${m.padEnd(4)} R=${r[m].meanR.toFixed(3)} χ=${r[m].chi.toFixed(3)} ` +
        `tasaE=${r[m].rateE.toFixed(1)}Hz calladas=${r[m].silent.toFixed(1)}% ` +
        `E=${r[m].energy.toFixed(1)}mJ/mm² ΔT=${r[m].peakDT.toFixed(2)}°C supresión=${r[m].suppression ?? 'no'}`);
    }
    // La crisis existe de verdad sin control.
    expect(r.off.meanR).toBeGreaterThan(PARAMS.metrics.Rcrisis);
    expect(r.off.suppression).toBeNull();
    for (const m of ['pid', 'mpc'] as const) {
      expect(r[m].finite).toBe(true);
      expect(r[m].meanR).toBeLessThan(0.7 * r.off.meanR);
      // Una segunda medida, ajena al controlador, debe coincidir.
      expect(r[m].chi).toBeLessThan(r.off.chi);
      // Y no vale lograrlo apagando la red.
      expect(r[m].silent).toBeLessThan(20);
      expect(r[m].rateE).toBeGreaterThan(0.5 * r[m].rateEBase);
      expect(r[m].peakDT).toBeLessThanOrEqual(PARAMS.thermal.max);
    }
  }
});
