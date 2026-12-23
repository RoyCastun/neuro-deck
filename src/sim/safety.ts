import type { Params } from './params.ts';
import { thermalCap } from './thermal.ts';

/** Supervisor común a todos los modos: saturación, derating y tope térmico exacto. */
export function supervise(cmd: number, dT: number, dt: number, kappa: number, p: Params): number {
  const { warn, max, tau } = p.thermal;
  let u = Number.isFinite(cmd) ? Math.min(p.optics.Imax, Math.max(0, cmd)) : 0;
  if (dT > warn) u *= Math.max(0, 1 - (dT - warn) / (max - warn));
  return Math.min(u, thermalCap(dT, dt, kappa, tau, max));
}
