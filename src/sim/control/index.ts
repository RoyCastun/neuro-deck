import type { Mode, OpsinKind, Params } from '../params.ts';
import { OffController, OpenLoopController, PidController } from './basic.ts';
import type { Controller } from './Controller.ts';
import { MpcController } from './mpc.ts';

export function createController(mode: Mode, p: Params, opsin: OpsinKind, kappa: number): Controller {
  switch (mode) {
    case 'off': return new OffController(p);
    case 'open': return new OpenLoopController(p);
    case 'pid': return new PidController(p);
    case 'mpc': return new MpcController(p, opsin, kappa);
  }
}
