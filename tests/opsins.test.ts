import { describe, expect, it } from 'vitest';
import { activationTarget, AmberPump, ChR2, photonRate, rectification } from '../src/sim/opsins.ts';
import { cloneParams } from '../src/sim/params.ts';

const p = cloneParams();
const c = p.chr2;
const dt = p.time.dt;

/** Tiempo al pico (ms), pico y meseta de O1 + γO2 con luz constante a -70 mV. */
function pulse(I: number, ms = 1000) {
  const ch = new ChR2(1, c);
  let peak = 0;
  let tPeak = 0;
  let g = 0;
  for (let t = dt; t <= ms; t += dt) {
    ch.step(0, I, -70, dt);
    g = ch.s[1]! + c.gamma * ch.s[2]!;
    if (g > peak) { peak = g; tPeak = t; }
  }
  return { peak, tPeak, plateau: g };
}

describe('ChR2', () => {
  it('conserva C1+O1+O2+C2 = 1 y mantiene ocupaciones válidas', () => {
    for (const I of [0, 0.01, 1, 15]) {
      const ch = new ChR2(1, c);
      for (let k = 0; k < 40_000; k++) {
        const light = k % 400 < 200 ? I : 0;
        ch.step(0, light, k % 7 === 0 ? 30 : -70, dt);
        const s = ch.s.subarray(0, 4);
        expect(Math.abs(s[0]! + s[1]! + s[2]! + s[3]! - 1)).toBeLessThan(1e-10);
        for (const x of s) if (x < -1e-12 || x > 1 + 1e-12) throw new Error(`ocupación ${x}`);
      }
    }
  });

  it('F desde primeros principios: 6.0e-4·λ con σ = 12e-20 m² y 6.0e-5·λ con 1.2e-20 m²', () => {
    const coef = (sigmaRet: number) => (photonRate(1, { ...c, sigmaRet }) * c.wLoss) / 470;
    expect(coef(12e-20)).toBeCloseTo(6.04e-4, 6);
    expect(coef(1.2e-20)).toBeCloseTo(6.04e-5, 7);
  });

  it('S0 tiene el umbral en 0.1 mW/cm² = 0.001 mW/mm²', () => {
    expect(activationTarget(0.001, c)).toBeCloseTo(0.5, 9);
    expect(activationTarget(0, c)).toBeLessThan(1e-9);
    expect(activationTarget(0.01, c)).toBeGreaterThan(0.999);
  });

  it('se activa más rápido con más luz y se desensibiliza (pico y meseta)', () => {
    const a = pulse(1);
    const b = pulse(10);
    console.log(`tiempo al pico: ${a.tPeak} ms a 1 mW/mm², ${b.tPeak} ms a 10 mW/mm²; ` +
      `meseta/pico ${(a.plateau / a.peak).toFixed(2)} y ${(b.plateau / b.peak).toFixed(2)}`);
    expect(b.tPeak).toBeLessThan(a.tPeak);
    expect(a.tPeak).toBeGreaterThan(5);
    expect(a.tPeak).toBeLessThan(25);
    expect(b.tPeak).toBeGreaterThan(1);
    expect(b.tPeak).toBeLessThan(6);
    // Referencia: integración independiente (Euler, dt = 0.01 ms) y estado estacionario
    // resuelto como sistema lineal, con las mismas tasas a -70 mV.
    expect(a.peak).toBeCloseTo(0.512, 2);
    expect(b.peak).toBeCloseTo(0.857, 2);
    expect(a.plateau).toBeCloseTo(0.2263, 2);
    expect(b.plateau).toBeCloseTo(0.4420, 2);
  });

  it('se recupera en oscuridad con constante de segundos', () => {
    const ch = new ChR2(1, c);
    for (let t = 0; t < 1000; t += dt) ch.step(0, 10, -70, dt);
    const after = ch.s[0]!;
    for (let t = 0; t < 1000; t += dt) ch.step(0, 0, -70, dt);
    const one = ch.s[0]!;
    for (let t = 0; t < 20_000; t += dt) ch.step(0, 0, -70, dt);
    expect(one).toBeGreaterThan(after);
    expect(one).toBeLessThan(0.7);
    expect(ch.s[0]!).toBeGreaterThan(0.95);
  });

  it('G(v) es continua en v = E y rectifica hacia adentro', () => {
    const limit = c.rectV1 / c.rectV0;
    for (const e of [0, 1e-9, -1e-9, 9.9e-7, 1.1e-6, -1.1e-6]) {
      expect(rectification(c.E + e, c)).toBeCloseTo(limit, 6);
    }
    expect(rectification(-70, c)).toBeGreaterThan(rectification(40, c));
  });
});

it('la bomba ámbar siempre hiperpolariza y se apaga sin luz', () => {
  const a = new AmberPump(1, p.amber);
  for (let k = 0; k < 200; k++) a.step(0, 1, dt);
  expect(a.current(0)).toBeLessThan(0);
  for (let k = 0; k < 400; k++) a.step(0, 0, dt);
  expect(Math.abs(a.current(0))).toBeLessThan(1e-6);
});
