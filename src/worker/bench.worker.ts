import { makeConfig, MODES, runExperiment } from '../sim/experiment.ts';
import { cloneParams } from '../sim/params.ts';
import type { FromBench, ToBench } from './protocol.ts';

self.onmessage = (ev: MessageEvent<ToBench>) => {
  const { opsin, thermalScale, seed, control } = ev.data;
  MODES.forEach((mode, i) => {
    const p = cloneParams();
    p.control = control;
    const metrics = runExperiment(makeConfig(mode, seed, opsin, thermalScale, p), () => performance.now());
    (self as unknown as { postMessage(m: FromBench): void }).postMessage({ metrics, done: i === MODES.length - 1 });
  });
};
