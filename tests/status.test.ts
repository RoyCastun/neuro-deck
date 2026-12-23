import { expect, it } from 'vitest';
import { SimClient } from '../src/ui/SimClient.ts';
import { statusOf, STATUS_WINDOW } from '../src/ui/status.ts';
import { SF } from '../src/worker/protocol.ts';

it('estado del HUD: prioridad y umbral', () => {
  expect(statusOf(0.37, false)).toBe('Hipersincronía');
  expect(statusOf(0.37, true)).toBe('Hipersincronía');
  expect(statusOf(0.35, true)).toBe('Tormenta contenida');
  expect(statusOf(0.2, false)).toBe('Nominal');
});

it('un cruce breve entre refrescos cuenta, y caduca', () => {
  const c = Object.create(SimClient.prototype) as SimClient;
  const samples = new Float32Array(200 * SF);
  for (let k = 0; k < 200; k++) {
    samples[k * SF] = 4 * k;
    samples[k * SF + 2] = k === 100 ? 0.37 : 0.2;
  }
  Object.assign(c, { samples, sampleCap: 200, sampleCount: 110 });
  expect(c.maxRecentR(STATUS_WINDOW)).toBeCloseTo(0.37, 6);
  Object.assign(c, { sampleCount: 190 });
  expect(c.maxRecentR(STATUS_WINDOW)).toBeCloseTo(0.2, 6);
});
