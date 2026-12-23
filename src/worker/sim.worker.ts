import { opticalCoverage } from '../sim/optics.ts';
import { cloneParams } from '../sim/params.ts';
import { Rng } from '../sim/rng.ts';
import { Simulation } from '../sim/simulation.ts';
import {
  H, MAX_SAMPLES, MAX_SPIKES, offsets, SF, type FromSim, type RunConfig, type ToSim, type Topology,
} from './protocol.ts';

const post = (m: FromSim, transfer: Transferable[] = []) =>
  (self as unknown as { postMessage(m: FromSim, t: Transferable[]): void }).postMessage(m, transfer);

const DRAWN_EDGES = 1400;
const MAX_LOG = 30_000; // muestras: 120 s
const POOL = 3;
/** Tiempo simulado máximo por turno y presupuesto de CPU: evita la espiral de retraso. */
const MAX_CHUNK = 60;
const BUDGET = 24;

let sim: Simulation | null = null;
let config: RunConfig;
let epoch = 0;
let playing = true;
let speed = 1;
let pool: ArrayBuffer[] = [];
let log: number[] = [];
let samples: number[] = [];
let spikes: number[] = [];
let iSum = 0;
let last = performance.now();
let debt = 0;
let latency = 0;
/** velocidad lograda (tiempo simulado / real), suavizada */
let achieved = 1;

function init(c: RunConfig): void {
  config = c;
  const p = cloneParams();
  p.storm.enabled = c.storm;
  p.control = c.control;
  sim = new Simulation({ params: p, seed: c.seed, mode: c.mode, opsin: c.opsin, thermalScale: c.thermalScale },
    () => performance.now());
  epoch++;
  log = [];
  samples = [];
  spikes = [];
  iSum = 0;
  debt = 0;
  latency = 0;
  pool = Array.from({ length: POOL }, () => new ArrayBuffer(4 * offsets(p.network.n).total));
  post({ type: 'ready', epoch, topology: topology(sim, c) });
}

function topology(s: Simulation, c: RunConfig): Topology {
  const { net } = s;
  const rng = new Rng(c.seed, 9);
  const keep = Math.min(1, DRAWN_EDGES / net.targets.length);
  const edges: number[] = [];
  for (let i = 0; i < net.n; i++) {
    for (let e = net.offsets[i]!; e < net.offsets[i + 1]!; e++) {
      if (rng.next() < keep) edges.push(i, net.targets[e]!);
    }
  }
  return {
    n: net.n, nE: net.nE, pos: Float32Array.from(net.pos), edges: Uint16Array.from(edges),
    coverage: opticalCoverage(net, s.T, c.opsin, s.params),
  };
}

function advance(s: Simulation, ms: number): number {
  const p = s.params.time;
  const every = Math.round(p.telemetryPeriod / p.dt);
  const t0 = performance.now();
  const start = s.t;
  while (s.t - start < ms) {
    s.step();
    iSum += s.I;
    latency = Math.max(latency, s.latency);
    for (let k = 0; k < s.spikes.length; k++) spikes.push(s.spikes[k]!, s.spikeTimes[k]!);
    if (s.steps % every === 0) {
      // I se promedia en el intervalo para no perder pulsos más cortos que la muestra.
      const row = [s.t, s.lfp, s.R, iSum / every, s.dT, s.rateE, s.rateI, s.energy];
      iSum = 0;
      samples.push(...row);
      if (log.length < MAX_LOG * SF) log.push(...row);
      if (samples.length >= MAX_SAMPLES * SF || performance.now() - t0 > BUDGET) break;
    }
  }
  return s.t - start;
}

function send(s: Simulation): void {
  const buffer = pool.pop();
  if (!buffer) return;
  const f = new Float32Array(buffer);
  const o = offsets(s.net.n);
  const nSpk = Math.min(MAX_SPIKES, spikes.length / 2);
  f[H.samples] = samples.length / SF;
  f[H.spikes] = nSpk;
  f[H.t] = s.t;
  f[H.I] = s.I;
  f[H.dT] = s.dT;
  f[H.R] = s.R;
  f[H.lfp] = s.lfp;
  f[H.rateE] = s.rateE;
  f[H.rateI] = s.rateI;
  f[H.energy] = s.energy;
  f[H.latency] = latency;
  f[H.storm] = s.stormActive ? 1 : 0;
  f[H.rate] = achieved;
  f.set(s.v, o.v);
  f.set(samples, o.samples);
  f.set(spikes.length > 2 * nSpk ? spikes.slice(0, 2 * nSpk) : spikes, o.spikes);
  samples = [];
  spikes = [];
  latency = 0;
  post({ type: 'snap', epoch, buffer }, [buffer]);
}

function tick(): void {
  const now = performance.now();
  const elapsed = now - last;
  last = now;
  // Sin buffers libres el hilo principal va atrasado: se espera en vez de acumular.
  if (sim && playing && pool.length > 0) {
    debt = Math.min(MAX_CHUNK, debt + elapsed * speed);
    const done = advance(sim, debt);
    debt = Math.max(0, debt - done);
    if (elapsed > 0) achieved += 0.05 * (done / elapsed - achieved);
    if (samples.length > 0) send(sim);
  }
  setTimeout(tick, Math.max(0, 15 - (performance.now() - now)));
}

self.onmessage = (ev: MessageEvent<ToSim>) => {
  const m = ev.data;
  switch (m.type) {
    case 'init': init(m.config); break;
    case 'update':
      config = m.config;
      sim?.reconfigure(m.config);
      break;
    case 'play': playing = m.playing; speed = m.speed; break;
    case 'storm': sim?.injectStorm(); break;
    case 'recycle':
      if (pool.length < POOL && sim && m.buffer.byteLength === 4 * offsets(sim.net.n).total) pool.push(m.buffer);
      break;
    case 'export':
      post({ type: 'export', config, samples: Float32Array.from(log), truncated: log.length >= MAX_LOG * SF });
      break;
  }
};
tick();
