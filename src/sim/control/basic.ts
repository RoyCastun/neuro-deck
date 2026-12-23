import type { Params } from '../params.ts';
import type { Controller, ControlInput } from './Controller.ts';

export class OffController implements Controller {
  readonly period: number;
  constructor(p: Params) {
    this.period = p.time.controlPeriod;
  }
  compute(): number {
    return 0;
  }
}

/** Tren periódico de pulsos, ciego a la sincronía. Se evalúa en cada paso físico. */
export class OpenLoopController implements Controller {
  readonly period: number;
  private readonly p: Params;
  constructor(p: Params) {
    this.period = p.time.dt;
    this.p = p;
  }
  compute({ t }: ControlInput): number {
    const { freq, width, irradiance } = this.p.control.open;
    return freq > 0 && t % (1000 / freq) < width ? irradiance : 0;
  }
}

/** PID sobre e = R - Rref con derivada filtrada y anti-windup por back-calculation. */
export class PidController implements Controller {
  readonly period: number;
  /** mW/mm² */
  integral = 0;
  private dFilt = 0;
  private prevR = -1;
  private prevCmd = 0;
  private readonly p: Params;

  constructor(p: Params) {
    this.period = p.time.controlPeriod;
    this.p = p;
  }

  compute({ R, uApplied }: ControlInput): number {
    const g = this.p.control.pid;
    const h = this.period;
    const e = R - this.p.control.Rref;
    // d(R)/dt en s⁻¹; sobre la medición, para no reaccionar a cambios de Rref.
    const d = this.prevR < 0 ? 0 : ((R - this.prevR) / h) * 1000;
    this.prevR = R;
    this.dFilt += (h / (g.tauD + h)) * (d - this.dFilt);

    // Back-calculation con la luz aplicada de verdad (incluye el recorte térmico).
    const aw = Math.min(0, uApplied - this.prevCmd) * Math.min(1, h / g.tauAw);
    // Cota inferior 0: en reposo (R < Rref) no se acumula integral negativa.
    this.integral = Math.max(0, this.integral + (g.Ki * e * h) / 1000 + aw);

    this.prevCmd = Math.max(0, g.Kp * e + this.integral + g.Kd * this.dFilt);
    // Solo actúa por encima del objetivo o mientras se descarga la integral.
    if (e <= 0 && this.integral === 0) this.prevCmd = 0;
    return this.prevCmd;
  }
}
