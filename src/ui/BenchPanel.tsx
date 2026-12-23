import { useEffect, useRef, useState } from 'react';
import type { Metrics } from '../sim/experiment.ts';
import { PARAMS } from '../sim/params.ts';
import type { FromBench, RunConfig, ToBench } from '../worker/protocol.ts';

const NAMES = { off: 'OFF', open: 'Open-Loop', pid: 'PID', mpc: 'MPC' } as const;

export function BenchPanel({ config, thermalLabel, onClose }: {
  config: RunConfig; thermalLabel: string; onClose: () => void;
}) {
  const [rows, setRows] = useState<Metrics[]>([]);
  const [state, setState] = useState<'run' | 'done' | 'error'>('run');
  const dialog = useRef<HTMLDialogElement>(null);
  const [fixed] = useState(config);

  useEffect(() => {
    dialog.current?.showModal();
    const w = new Worker(new URL('../worker/bench.worker.ts', import.meta.url), { type: 'module' });
    setRows([]);
    w.onmessage = (e: MessageEvent<FromBench>) => {
      setRows((r) => [...r, e.data.metrics]);
      if (e.data.done) setState('done');
    };
    w.onerror = () => setState('error');
    const { opsin, thermalScale, seed, control } = fixed;
    w.postMessage({ opsin, thermalScale, seed, control } satisfies ToBench);
    return () => w.terminate();
  }, [fixed]);

  return (
    <dialog ref={dialog} onClose={onClose}>
      <h2>Benchmark comparativo</h2>
      <p>
        Semilla {fixed.seed}, la misma red y la misma tormenta ({PARAMS.storm.start / 1000}–
        {(PARAMS.storm.start + PARAMS.storm.duration) / 1000} s) para los 4 modos, con los ajustes actuales.
      </p>
      <div className="scroll">
        <table>
          <thead><tr>
            <th>Modo</th><th>R en crisis</th><th>χ en crisis</th><th>Supresión (ms)</th><th>Tasa E (Hz)</th>
            <th>E calladas (%)</th><th>Energía (mJ/mm²)</th><th>Pico {thermalLabel} (°C)</th>
          </tr></thead>
          <tbody>{rows.map((r) => (
            <tr key={r.mode}>
              <th>{NAMES[r.mode]}</th><td>{r.meanR.toFixed(3)}</td><td>{r.chi.toFixed(3)}</td>
              <td>{r.suppression === null ? 'no suprimida' : r.suppression.toFixed(0)}</td>
              <td>{r.rateE.toFixed(1)}</td><td>{r.silent.toFixed(1)}</td>
              <td>{r.energy.toFixed(2)}</td><td>{r.peakDT.toFixed(3)}</td>
            </tr>
          ))}</tbody>
        </table>
      </div>
      <p role="status">
        {state === 'run' && `Calculando ${rows.length + 1} de 4…`}
        {state === 'done' && 'Es una sola semilla; docs/benchmark-report.md resume 12.'}
        {state === 'error' && 'El benchmark falló. Ciérralo y vuelve a intentarlo.'}
      </p>
      <button onClick={() => dialog.current?.close()}>Cerrar</button>
    </dialog>
  );
}
