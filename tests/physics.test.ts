import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { stepNeuron } from '../src/sim/izhikevich.ts';
import { buildNetwork } from '../src/sim/network.ts';
import { GolombChi, kuramoto, PhaseTracker } from '../src/sim/observables.ts';
import { transmission } from '../src/sim/optics.ts';
import { cloneParams } from '../src/sim/params.ts';
import { Rng } from '../src/sim/rng.ts';
import { supervise } from '../src/sim/safety.ts';
import { Thermal } from '../src/sim/thermal.ts';

const p = cloneParams();

function spikesOf(cell: 'RS' | 'FS', I: number, ms = 1000, dt = p.time.dt): number[] {
  const v = Float64Array.of(-65);
  const u = Float64Array.of(-13);
  const out: number[] = [];
  for (let k = 0; k * dt < ms; k++) {
    const f = stepNeuron(v, u, 0, p.neuron[cell], I, 0, dt, p.neuron);
    if (f >= 0) out.push((k + f) * dt);
  }
  return out;
}

describe('neurona', () => {
  it('RS se adapta y FS dispara más rápido', () => {
    const rs = spikesOf('RS', 10);
    const isi = rs.slice(1).map((t, i) => t - rs[i]!);
    expect(isi.at(-1)!).toBeGreaterThan(isi[0]!);
    expect(spikesOf('FS', 10).length).toBeGreaterThan(rs.length);
  });

  it('respeta la reobase', () => {
    expect(spikesOf('RS', p.neuron.rheobase * 0.9, 3000).length).toBeLessThan(3);
    expect(spikesOf('RS', p.neuron.rheobase * 1.2, 3000).length).toBeGreaterThan(5);
  });

  it('la tasa apenas cambia al reducir dt a la mitad', () => {
    for (const cell of ['RS', 'FS'] as const) {
      const a = spikesOf(cell, 10, 4000).length;
      const b = spikesOf(cell, 10, 4000, p.time.dt / 2).length;
      expect(Math.abs(a - b) / b).toBeLessThan(0.05);
    }
  });

  it('signos sinápticos: GABA hiperpolariza por encima de E_i y AMPA despolariza', () => {
    const run = (g: number, E: number) => {
      const v = Float64Array.of(-60);
      const u = Float64Array.of(-12);
      stepNeuron(v, u, 0, p.neuron.RS, g * E, g, 0.25, p.neuron);
      return v[0]!;
    };
    expect(run(0.5, p.synapse.Ei)).toBeLessThan(run(0, 0));
    expect(run(0.5, p.synapse.Ee)).toBeGreaterThan(run(0, 0));
  });

  it('RK4 subdividido es estable con g·dt muy por encima del límite explícito', () => {
    const G = 80; // g·dt = 20, frente al límite ≈ 2.785
    const v = Float64Array.of(-60);
    const u = Float64Array.of(-12);
    for (let k = 0; k < 4000; k++) stepNeuron(v, u, 0, p.neuron.RS, G * p.synapse.Ei, G, 0.25, p.neuron);
    expect(v[0]!).toBeCloseTo(p.synapse.Ei, 0);
  });
});

describe('Kuramoto y χ', () => {
  it('casos límite', () => {
    expect(kuramoto([], 0)).toBe(0);
    expect(kuramoto([1], 1)).toBe(0);
    expect(kuramoto(new Array(50).fill(2), 50)).toBeCloseTo(1, 12);
    const rng = new Rng(3);
    let mean = 0;
    for (let k = 0; k < 300; k++) {
      mean += kuramoto(Array.from({ length: 50 }, () => 2 * Math.PI * rng.next()), 50) / 300;
    }
    expect(mean).toBeLessThan(0.12);
  });

  it('las neuronas calladas se excluyen y no simulan sincronía', () => {
    const tr = new PhaseTracker(40, p.observables);
    const rng = new Rng(5);
    for (let i = 0; i < 40; i++) {
      const phase = 100 * rng.next();
      for (let k = 0; k < 8; k++) tr.spike(i, phase + 100 * k);
    }
    // Tras el último spike pasan por 1-3 ISI: la fase no debe acumularse en 2π.
    for (const t of [850, 900, 950, 1000]) expect(tr.order(t)).toBeLessThan(0.45);
    expect(tr.order(1500)).toBe(0);
    expect(tr.active).toBe(0);
  });

  it('detecta una red al unísono y trata la ráfaga como un evento', () => {
    const tr = new PhaseTracker(40, p.observables);
    for (let k = 0; k < 8; k++) {
      for (let i = 0; i < 40; i++) for (const d of [0, 4, 8]) tr.spike(i, 100 * k + d + 0.01 * i);
    }
    expect(tr.order(750)).toBeGreaterThan(0.99);
  });

  it('χ vale 1 al unísono, ~0 con independencia, y recorta los spikes', () => {
    const rng = new Rng(8);
    const same = new GolombChi(100, p.observables.chiClip);
    const indep = new GolombChi(100, p.observables.chiClip);
    for (let k = 0; k < 2000; k++) {
      same.add(new Float64Array(100).fill(-65 + 5 * rng.normal()));
      indep.add(Float64Array.from({ length: 100 }, () => -65 + 5 * rng.normal()));
    }
    expect(same.value()).toBeCloseTo(1, 6);
    expect(indep.value()).toBeLessThan(0.15);
    const flat = new GolombChi(2, p.observables.chiClip);
    for (const x of [-40, 30, -10, 30]) flat.add(Float64Array.of(x, x));
    expect(flat.value()).toBe(0);
  });
});

describe('óptica, temperatura y seguridad', () => {
  it('atenuación: ~4 % en el eje y ~0.08 % en el borde a z = 0.4 mm', () => {
    expect(transmission(0, 0, p.optics)).toBeCloseTo(1, 12);
    expect(transmission(0.4, 0, p.optics)).toBeCloseTo(0.04, 2);
    expect(transmission(0.4, 0.3, p.optics)).toBeCloseTo(0.0008, 4);
  });

  it('ΔT ≥ 0 y decae de forma monótona al apagar la luz', () => {
    const th = new Thermal();
    for (let k = 0; k < 4000; k++) th.step(15, 0.25, 0.12, p.thermal.tau);
    let prev = th.dT;
    expect(prev).toBeGreaterThan(0);
    for (let k = 0; k < 40_000; k++) {
      th.step(0, 0.25, 0.12, p.thermal.tau);
      expect(th.dT >= 0 && th.dT < prev).toBe(true);
      prev = th.dT;
    }
  });

  it('el supervisor contiene cualquier orden, incluso inválida', () => {
    for (const cmd of [1e9, NaN, Infinity, -5]) {
      const th = new Thermal();
      th.dT = 1.499;
      const kappa = 10; // calentamiento absurdo: solo el tope exacto puede contenerlo
      for (let k = 0; k < 20_000; k++) {
        const I = supervise(cmd, th.dT, 0.25, kappa, p);
        expect(I >= 0 && I <= p.optics.Imax).toBe(true);
        th.step(I, 0.25, kappa, p.thermal.tau);
        expect(th.dT).toBeLessThanOrEqual(p.thermal.max + 1e-12);
      }
    }
  });
});

describe('estructura', () => {
  it('la red respeta proporción, rangos y conserva el peso total al cambiar n', () => {
    for (const n of [250, 400]) {
      const q = cloneParams();
      q.network.n = n;
      const net = buildNetwork(q, 4);
      expect(net.nE / n).toBeCloseTo(0.8, 6);
      let ee = 0;
      for (let i = 0; i < net.nE; i++) {
        for (let e = net.offsets[i]!; e < net.offsets[i + 1]!; e++) if (net.targets[e]! < net.nE) ee += net.weights[e]!;
      }
      expect(Math.abs(ee / net.nE - q.network.wEE) / q.network.wEE).toBeLessThan(0.03);
    }
  });

  it('src/sim no importa React, Three ni usa el DOM', () => {
    const files = readdirSync('src/sim', { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.ts'));
    expect(files.length).toBeGreaterThan(10);
    for (const f of files) {
      const src = readFileSync(`src/sim/${f}`, 'utf8');
      for (const m of src.matchAll(/from '([^']+)'/g)) expect(m[1]!.startsWith('.')).toBe(true);
      expect(/\b(window|document)\./.test(src)).toBe(false);
    }
  });
});
