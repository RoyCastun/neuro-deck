/**
 * Identifica el modelo reducido del MPC, por separado para cada opsina.
 * Usa semillas distintas a las del benchmark y valida con semillas no ajustadas.
 */
import { writeFileSync } from 'node:fs';
import { reducedStep } from '../src/sim/control/mpc.ts';
import { cloneParams, type OpsinKind, type ReducedParams } from '../src/sim/params.ts';
import { Rng } from '../src/sim/rng.ts';
import { Simulation } from '../src/sim/simulation.ts';

const FIT = [9001, 9002, 9003, 9004];
const HOLD = [9101, 9102];
const T_END = 11000;
const T_FROM = 1500;

interface Trace {
  u: number[];
  drive: number[];
  R: number[];
}

/** Red en tormenta sostenida, excitada con escalones de luz aleatorios. */
function record(seed: number, opsin: OpsinKind): Trace {
  const p = cloneParams();
  p.storm.start = 500;
  p.storm.duration = T_END;
  // Escala física: el derating no recorta la excitación.
  const sim = new Simulation({ params: p, seed, mode: 'off', opsin, thermalScale: 'physical' });
  const rng = new Rng(seed, 77);
  let level = 0;
  let until = T_FROM + 500;
  sim.override = (t) => {
    if (t >= until) {
      level = rng.next() < 0.3 ? 0 : p.optics.Imax * rng.next() ** 2;
      until = t + 100 + 500 * rng.next();
    }
    return level;
  };
  const tr: Trace = { u: [], drive: [], R: [] };
  const every = p.time.controlPeriod / p.time.dt;
  let uSum = 0;
  while (sim.t < T_END) {
    sim.step();
    uSum += sim.I;
    if (sim.steps % every !== 0) continue;
    if (sim.t > T_FROM) {
      let m = 0;
      if (opsin === 'amber_e') for (const q of sim.amber.q) m += q / sim.amber.q.length;
      else for (let i = 0; i < sim.chr2.n; i++) {
        m += (sim.chr2.s[5 * i + 1]! + p.chr2.gamma * sim.chr2.s[5 * i + 2]!) / sim.chr2.n;
      }
      tr.u.push(uSum / every);
      tr.drive.push(m);
      tr.R.push(sim.R);
    }
    uSum = 0;
  }
  return tr;
}

/** Búsqueda por entropía cruzada en escala logarítmica, determinista. */
function cem(f: (x: number[]) => number, lo: number[], hi: number[]): number[] {
  const rng = new Rng(7, 0);
  const mu = lo.map((l, i) => (Math.log(l) + Math.log(hi[i]!)) / 2);
  const sd = lo.map((l, i) => (Math.log(hi[i]!) - Math.log(l)) / 3);
  let best = { J: Infinity, x: mu.map(Math.exp) };
  for (let it = 0; it < 40; it++) {
    const pop = Array.from({ length: 60 }, () => {
      const z = mu.map((m, i) =>
        Math.min(Math.log(hi[i]!), Math.max(Math.log(lo[i]!), m + sd[i]! * rng.normal())));
      const x = z.map(Math.exp);
      return { z, x, J: f(x) };
    }).sort((a, b) => a.J - b.J);
    if (pop[0]!.J < best.J) best = pop[0]!;
    const elite = pop.slice(0, 10);
    for (let i = 0; i < mu.length; i++) {
      mu[i] = elite.reduce((s, e) => s + e.z[i]!, 0) / elite.length;
      sd[i] = Math.sqrt(elite.reduce((s, e) => s + (e.z[i]! - mu[i]!) ** 2, 0) / elite.length) + 1e-3;
    }
  }
  return best.x;
}

const DT = cloneParams().time.controlPeriod;

function simulate(tr: Trace, m: ReducedParams, d: number): { a: number[]; r: number[] } {
  let s = { a: 0, h: 1, r: tr.R[0]!, th: 0 };
  const a: number[] = [];
  const r: number[] = [];
  for (const u of tr.u) {
    s = reducedStep(s, u, d, DT, m, 0, 1);
    a.push(s.a);
    r.push(s.r);
  }
  return { a, r };
}

/** Escala por mínimos cuadrados y error cuadrático de y ≈ c·x. */
function scaled(x: number[], y: number[]): number {
  let xy = 0;
  let xx = 1e-12;
  for (let i = 0; i < x.length; i++) { xy += x[i]! * y[i]!; xx += x[i]! ** 2; }
  const c = xy / xx;
  return x.reduce((s, v, i) => s + (y[i]! - c * v) ** 2, 0);
}

const r2 = (pred: number[], y: number[]) => {
  const m = y.reduce((s, v) => s + v, 0) / y.length;
  const sse = pred.reduce((s, v, i) => s + (v - y[i]!) ** 2, 0);
  return 1 - sse / y.reduce((s, v) => s + (v - m) ** 2, 0);
};

function identify(opsin: OpsinKind): ReducedParams {
  const fit = FIT.map((s) => record(s, opsin));
  const base = { tauR: 60, b: 0 };
  const isChR2 = opsin === 'chr2_pv';
  // Etapa 1: cinética de la opsina. La bomba ámbar no se desensibiliza (β = 0).
  const o = cem(
    ([Is, tauA, beta, tauRec]) => fit.reduce((J, tr) => J + scaled(simulate(tr, {
      Is: Is!, tauA: tauA!, beta: isChR2 ? beta! : 0, tauRec: tauRec!, ...base }, 0).a, tr.drive), 0),
    [0.2, 2, 1e-5, 200], [60, 80, 5e-2, 8000]);
  const opt = { Is: o[0]!, tauA: o[1]!, beta: isChR2 ? o[2]! : 0, tauRec: isChR2 ? o[3]! : 1000 };
  // Etapa 2: sincronía. d (severidad de la tormenta) es común a todas las semillas.
  const q = cem(
    ([tauR, b, d]) => fit.reduce((J, tr) => J + simulate(tr, { ...opt, tauR: tauR!, b: b! }, d!).r
      .reduce((s, v, i) => s + (v - tr.R[i]!) ** 2, 0), 0),
    [15, 1e-4, 0.3], [400, 1, 1]);
  const m: ReducedParams = { ...opt, tauR: q[0]!, b: q[1]! };
  const score = (t: Trace[]) => t.map((tr) => r2(simulate(tr, m, q[2]!).r, tr.R).toFixed(2)).join(', ');
  console.log(`${opsin}:`, m, `d = ${q[2]!.toFixed(2)}`);
  console.log(`  R² de R(t), simulación libre: ajuste [${score(fit)}], validación [${
    score(HOLD.map((s) => record(s, opsin)))}]`);
  const round = (x: number) => Number(x.toPrecision(4));
  return Object.fromEntries(Object.entries(m).map(([k, v]) => [k, round(v)])) as unknown as ReducedParams;
}

const out = { chr2_pv: identify('chr2_pv'), amber_e: identify('amber_e') };
writeFileSync('src/sim/identified.ts',
  '// Generado por `npm run identify`. No editar a mano.\nexport const IDENTIFIED = ' +
  JSON.stringify(out, null, 2).replace(/"(\w+)":/g, '$1:') + ';\n');
