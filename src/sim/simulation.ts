import { createController } from './control/index.ts';
import type { Controller } from './control/Controller.ts';
import { stepNeuron } from './izhikevich.ts';
import { buildNetwork, type Network } from './network.ts';
import { PhaseTracker } from './observables.ts';
import { AmberPump, ChR2 } from './opsins.ts';
import { transmissionMap } from './optics.ts';
import type { Mode, OpsinKind, Params, ThermalScale } from './params.ts';
import { Rng } from './rng.ts';
import { supervise } from './safety.ts';
import { Thermal } from './thermal.ts';

export interface SimConfig {
  params: Params;
  seed: number;
  mode: Mode;
  opsin: OpsinKind;
  thermalScale: ThermalScale;
}

/** Simulación completa. No usa DOM ni reloj propio: `clock` solo mide la latencia. */
export class Simulation {
  readonly net: Network;
  readonly T: Float64Array;
  readonly v: Float64Array;
  readonly u: Float64Array;
  readonly ge: Float64Array;
  readonly gi: Float64Array;
  readonly chr2: ChR2;
  readonly amber: AmberPump;
  readonly phase: PhaseTracker;

  steps = 0;
  /** irradiancia aplicada, mW/mm² en la punta */
  I = 0;
  R = 0;
  lfp = 0;
  rateE = 0;
  rateI = 0;
  /** mJ/mm² en la punta */
  energy = 0;
  latency = 0;
  /** máximo observado de g_total·dt (ver neuron.maxGdt) */
  maxGdt = 0;
  storm: { start: number; end: number } | null;
  /** spikes del último paso */
  spikes: number[] = [];
  spikeTimes: number[] = [];

  mode: Mode;
  opsin: OpsinKind;
  thermalScale: ThermalScale;
  params: Params;
  /** Si no es null, sustituye al controlador (identificación del modelo reducido). */
  override: ((t: number) => number) | null = null;

  private controller: Controller;
  private readonly thermal = new Thermal();
  private readonly noise: Float64Array;
  private readonly rng: Rng;
  private readonly queue: number[][];
  private readonly clock: () => number;
  private cmd = 0;
  private uSum = 0;
  private uCount = 0;

  constructor(cfg: SimConfig, clock: () => number = () => 0) {
    const p = cfg.params;
    this.params = p;
    this.mode = cfg.mode;
    this.opsin = cfg.opsin;
    this.thermalScale = cfg.thermalScale;
    this.clock = clock;
    this.net = buildNetwork(p, cfg.seed);
    this.T = transmissionMap(this.net, p.optics);
    const { n, nE } = this.net;
    this.rng = new Rng(cfg.seed, 2);
    this.v = new Float64Array(n);
    this.u = new Float64Array(n);
    this.ge = new Float64Array(n);
    this.gi = new Float64Array(n);
    this.noise = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      this.v[i] = p.neuron.v0 + 5 * this.rng.normal();
      this.u[i] = p.neuron.RS.b * this.v[i]!;
    }
    this.chr2 = new ChR2(n - nE, p.chr2);
    this.amber = new AmberPump(nE, p.amber);
    this.phase = new PhaseTracker(nE, p.observables);
    const delay = Math.max(1, Math.round(p.network.delay / p.time.dt));
    this.queue = Array.from({ length: delay }, () => []);
    this.storm = p.storm.enabled
      ? { start: p.storm.start, end: p.storm.start + p.storm.duration }
      : null;
    this.controller = createController(this.mode, p, this.opsin, this.kappa);
  }

  get t(): number {
    return this.steps * this.params.time.dt;
  }
  get dT(): number {
    return this.thermal.dT;
  }
  get kappa(): number {
    return this.params.thermal.kappa[this.thermalScale];
  }
  get stormActive(): boolean {
    return this.storm !== null && this.t >= this.storm.start && this.t < this.storm.end;
  }

  injectStorm(): void {
    this.storm = { start: this.t, end: this.t + this.params.storm.duration };
  }

  /** Cambios en vivo. Reinicia el controlador, no la red. */
  reconfigure(c: { mode?: Mode; opsin?: OpsinKind; thermalScale?: ThermalScale; control?: Params['control'] }): void {
    if (c.mode) this.mode = c.mode;
    if (c.opsin) this.opsin = c.opsin;
    if (c.thermalScale) this.thermalScale = c.thermalScale;
    if (c.control) this.params = { ...this.params, control: c.control };
    this.controller = createController(this.mode, this.params, this.opsin, this.kappa);
    this.cmd = 0;
  }

  step(): void {
    const p = this.params;
    const { dt } = p.time;
    const t = this.t;
    const { net, v, u, ge, gi, noise } = this;
    const { n, nE } = net;

    // 1. Control y supervisor de seguridad
    const every = Math.max(1, Math.round(this.controller.period / dt));
    if (this.override) {
      this.cmd = this.override(t);
    } else if (this.steps % every === 0) {
      const t0 = this.clock();
      this.cmd = this.controller.compute({
        t, R: this.R, dT: this.dT, uApplied: this.uCount ? this.uSum / this.uCount : 0,
      });
      this.latency = this.clock() - t0;
      this.uSum = 0;
      this.uCount = 0;
    }
    this.I = supervise(this.cmd, this.dT, dt, this.kappa, p);
    this.uSum += this.I;
    this.uCount++;

    // 2. Spikes que llegan tras el retardo axonal
    const storm = this.stormActive;
    const sInh = storm ? p.storm.inhibition : 1;
    const sExc = storm ? p.storm.excitation : 1;
    const slot = this.steps % this.queue.length;
    for (const i of this.queue[slot]!) {
      const isE = i < nE;
      for (let e = net.offsets[i]!; e < net.offsets[i + 1]!; e++) {
        const j = net.targets[e]!;
        const w = net.weights[e]!;
        if (isE) ge[j]! += j < nE ? w * sExc : w;
        else gi[j]! += w;
      }
    }
    const fired: number[] = [];
    this.spikeTimes = [];

    // 3. Neuronas
    const { Ee, Ei, tauE, tauI } = p.synapse;
    const kE = Math.exp(-dt / tauE);
    const kI = Math.exp(-dt / tauI);
    const bg = p.background;
    const kN = Math.exp(-dt / bg.tau);
    const sN = Math.sqrt(1 - kN * kN);
    const amber = this.opsin === 'amber_e';
    let lfp = 0;
    let nFiredE = 0;
    for (let i = 0; i < n; i++) {
      const isE = i < nE;
      const x = v[i]!;
      noise[i] = noise[i]! * kN + sN * this.rng.normal();
      const gE = ge[i]!;
      // La tormenta escala la inhibición aquí; el estado gi sigue su propia dinámica.
      const gI = gi[i]! * sInh;
      let J = gE * Ee + gI * Ei + (isE ? bg.muE + bg.sdE * noise[i]! : bg.muI + bg.sdI * noise[i]!);
      let G = gE + gI;
      if (isE) {
        lfp += Math.abs(gE * (Ee - x)) + Math.abs(gI * (Ei - x));
        this.amber.step(i, amber ? this.I * this.T[i]! : 0, dt);
        J += this.amber.current(i);
      } else {
        const k = i - nE;
        this.chr2.step(k, amber ? 0 : this.I * this.T[i]!, x, dt);
        const g = this.chr2.conductance(k, x);
        J += g * p.chr2.E;
        G += g;
      }
      if (G * dt > this.maxGdt) this.maxGdt = G * dt;
      const f = stepNeuron(v, u, i, isE ? p.neuron.RS : p.neuron.FS, J, G, dt, p.neuron);
      if (f >= 0) {
        fired.push(i);
        const ts = t + f * dt;
        this.spikeTimes.push(ts);
        if (isE) {
          nFiredE++;
          this.phase.spike(i, ts);
        }
      }
      ge[i] = gE * kE;
      gi[i] = gi[i]! * kI;
    }
    this.queue[slot] = fired;
    this.spikes = fired;
    this.steps++;

    // 4. Temperatura, energía y observables (todos causales)
    this.thermal.step(this.I, dt, this.kappa, p.thermal.tau);
    this.energy += this.I * dt * 1e-3; // mW·ms = 10⁻³ mJ
    const o = p.observables;
    this.lfp += (1 - Math.exp(-dt / o.tauLfp)) * (lfp / nE - this.lfp);
    const kR = Math.exp(-dt / o.tauRate);
    this.rateE = this.rateE * kR + ((1 - kR) * nFiredE * 1000) / (nE * dt);
    this.rateI = this.rateI * kR + ((1 - kR) * (fired.length - nFiredE) * 1000) / ((n - nE) * dt);
    const obs = Math.max(1, Math.round(p.time.observePeriod / dt));
    if (this.steps % obs === 0) {
      const a = 1 - Math.exp((-obs * dt) / o.tauR);
      this.R += a * (this.phase.order(this.t) - this.R);
    }
  }

  isFinite(): boolean {
    for (const x of [this.v, this.u, this.ge, this.gi, this.chr2.s, this.amber.q]) {
      for (let i = 0; i < x.length; i++) if (!Number.isFinite(x[i]!)) return false;
    }
    return [this.R, this.lfp, this.I, this.dT, this.energy].every(Number.isFinite);
  }
}
