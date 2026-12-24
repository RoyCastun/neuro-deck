import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { DeckScene } from '../render/DeckScene.ts';
import { cloneParams, PARAMS, type Mode, type OpsinKind, type Params } from '../sim/params.ts';
import { H, SF, type RunConfig, type Topology } from '../worker/protocol.ts';
import { BenchPanel } from './BenchPanel.tsx';
import { drawCharts } from './charts.ts';
import { download, toCsv, toJson } from './exporter.ts';
import { SimClient } from './SimClient.ts';
import { statusOf, STATUS_WINDOW } from './status.ts';

const MODES: [Mode, string][] = [['off', 'OFF'], ['open', 'Open-Loop'], ['pid', 'PID'], ['mpc', 'MPC']];
const PRESETS: { name: string; mode: Mode; storm: boolean }[] = [
  { name: 'Basal', mode: 'off', storm: false },
  { name: 'Tormenta sin control', mode: 'off', storm: true },
  { name: 'Tormenta + PID', mode: 'pid', storm: true },
  { name: 'Tormenta + MPC', mode: 'mpc', storm: true },
];
const SPEEDS = [0.1, 0.25, 0.5, 1];
const LABEL = {
  didactic: { short: 'ΔT escalada*', full: 'ΔT escalada (modelo didáctico)' },
  physical: { short: 'ΔT física aprox.', full: 'ΔT (escala física aproximada)' },
};
const NARROW = '(max-width: 900px)';

const initial = (): RunConfig => ({
  seed: 1, mode: 'mpc', opsin: 'chr2_pv', thermalScale: 'didactic', storm: true, control: cloneParams().control,
});

export function App() {
  const [config, setConfig] = useState(initial);
  const [playing, setPlaying] = useState(true);
  const [speed, setSpeed] = useState(0.5);
  const [error, setError] = useState('');
  const [bench, setBench] = useState(false);
  const [client, setClient] = useState<SimClient | null>(null);
  const [topology, setTopology] = useState<Topology | null>(null);
  const live = useRef(config);
  live.current = config;

  useEffect(() => {
    const c = new SimClient(live.current, setError);
    const off = c.onTopology(setTopology);
    setClient(c);
    return () => { off(); c.dispose(); };
  }, []);
  useEffect(() => client?.send({ type: 'play', playing, speed }), [client, playing, speed]);

  /** Cambio en vivo: conserva la red y reinicia solo el controlador. */
  const update = (patch: Partial<RunConfig>) => {
    const next = { ...config, ...patch };
    setConfig(next);
    client?.send({ type: 'update', config: next });
  };
  /** Corrida nueva desde t = 0, reproducible con la semilla. */
  const restart = (patch: Partial<RunConfig> = {}) => {
    const next = { ...config, ...patch };
    setConfig(next);
    setPlaying(true);
    client?.send({ type: 'init', config: next });
  };
  const control = <K extends 'open' | 'pid' | 'mpc'>(k: K, patch: Partial<Params['control'][K]>) =>
    update({ control: { ...config.control, [k]: { ...config.control[k], ...patch } } });

  const save = async (kind: 'json' | 'csv') => {
    if (!client) return;
    const data = await client.requestExport();
    const name = `neuro-deck_${data.config.mode}_semilla-${data.config.seed}.${kind}`;
    download(name, kind === 'json' ? toJson(data) : toCsv(data), kind === 'json' ? 'application/json' : 'text/csv');
  };

  const { open, pid, mpc } = config.control;
  const amber = config.opsin === 'amber_e';
  const thermal = LABEL[config.thermalScale];

  return (
    <div className="deck">
      <header>
        <h1>NEURO-DECK</h1>
        <div className="seg" role="group" aria-label="Modo de control">
          {MODES.map(([m, name]) => (
            <button key={m} aria-pressed={config.mode === m} onClick={() => update({ mode: m })}>{name}</button>
          ))}
        </div>
        <button onClick={() => setPlaying(!playing)}>{playing ? 'Pausar' : 'Reanudar'}</button>
        <button onClick={() => restart()}>Reiniciar</button>
        <button className="danger" onClick={() => client?.send({ type: 'storm' })}>Inyectar tormenta</button>
        <span className="grow" />
        <button onClick={() => setBench(true)}>Benchmark comparativo</button>
      </header>
      {error && <p className="error" role="alert">Error de simulación: {error}. Recarga la página.</p>}

      <aside className="controls">
        <Section title="Presets">
          <div className="presets">
            {PRESETS.map((p) => (
              <button key={p.name} aria-pressed={config.mode === p.mode && config.storm === p.storm}
                onClick={() => restart({ mode: p.mode, storm: p.storm })}>{p.name}</button>
            ))}
          </div>
        </Section>
        <Section title="Corrida">
          <label className="row"><span>Semilla</span>
            <input type="number" min={0} max={4294967295} step={1} value={config.seed}
              onChange={(e) => restart({ seed: Math.max(0, Math.floor(Number(e.target.value) || 0)) })} />
          </label>
          <label className="row"><span>Velocidad</span>
            <select value={speed} onChange={(e) => setSpeed(Number(e.target.value))}>
              {SPEEDS.map((s) => <option key={s} value={s}>{s}×</option>)}
            </select>
          </label>
          <label className="row"><span>Opsina</span>
            <select value={config.opsin} onChange={(e) => restart({ opsin: e.target.value as OpsinKind })}>
              <option value="chr2_pv">ChR2 en PV+</option>
              <option value="amber_e">Ámbar en E</option>
            </select>
          </label>
          <label className="row"><span>Térmica</span>
            <select value={config.thermalScale}
              onChange={(e) => restart({ thermalScale: e.target.value as RunConfig['thermalScale'] })}>
              <option value="didactic">Escalada</option>
              <option value="physical">Física aprox.</option>
            </select>
          </label>
        </Section>
        {(config.mode === 'pid' || config.mode === 'mpc') && (
          <Section title="Objetivo">
            <Slider label="R_ref" min={0.1} max={0.6} step={0.01} value={config.control.Rref}
              onChange={(Rref) => update({ control: { ...config.control, Rref } })} />
          </Section>
        )}
        {config.mode === 'open' && (
          <Section title="Controlador: Open-Loop">
            <Slider label="Frecuencia" unit="Hz" min={1} max={100} step={1} value={open.freq} onChange={(freq) => control('open', { freq })} />
            <Slider label="Pulso" unit="ms" min={0.5} max={50} step={0.5} value={open.width} onChange={(width) => control('open', { width })} />
            <Slider label="Irradiancia" unit="mW/mm²" min={0} max={PARAMS.optics.Imax} step={0.5} value={open.irradiance}
              onChange={(irradiance) => control('open', { irradiance })} />
          </Section>
        )}
        {config.mode === 'pid' && (
          <Section title="Controlador: PID">
            <Slider label="Kp" min={0} max={80} step={1} value={pid.Kp} onChange={(Kp) => control('pid', { Kp })} />
            <Slider label="Ki" unit="s⁻¹" min={0} max={400} step={5} value={pid.Ki} onChange={(Ki) => control('pid', { Ki })} />
            <Slider label="Kd" unit="s" min={0} max={3} step={0.05} value={pid.Kd} onChange={(Kd) => control('pid', { Kd })} />
          </Section>
        )}
        {config.mode === 'mpc' && (
          <Section title="Controlador: MPC">
            <Slider label="Horizonte" unit="×10 ms" min={5} max={50} step={1} value={mpc.horizon} onChange={(horizon) => control('mpc', { horizon })} />
            <Slider label="Peso R" min={0} max={5} step={0.1} value={mpc.wR} onChange={(wR) => control('mpc', { wR })} />
            <Slider label="Peso u²" min={0} max={0.1} step={0.001} value={mpc.wU} onChange={(wU) => control('mpc', { wU })} />
            <Slider label="Peso Δu²" min={0} max={5} step={0.05} value={mpc.wDu} onChange={(wDu) => control('mpc', { wDu })} />
            <Slider label="Peso ΔT" min={0} max={2} step={0.05} value={mpc.wT} onChange={(wT) => control('mpc', { wT })} />
          </Section>
        )}
        <Section title="Tormenta" closed>
          <label className="check">
            <input type="checkbox" checked={config.storm} onChange={(e) => restart({ storm: e.target.checked })} />
            Programada de {PARAMS.storm.start / 1000} a {(PARAMS.storm.start + PARAMS.storm.duration) / 1000} s
          </label>
          <p className="note">GABA ×{PARAMS.storm.inhibition} y E→E ×{PARAMS.storm.excitation}. Cambiarla reinicia la corrida.</p>
        </Section>
        <Section title="Exportar" closed>
          <div className="pair">
            <button onClick={() => void save('json')}>JSON</button>
            <button onClick={() => void save('csv')}>CSV</button>
          </div>
        </Section>
      </aside>

      <main>{client && <Scene client={client} amber={amber} />}</main>
      {client && <Telemetry client={client} config={config} thermal={thermal} topology={topology} />}
      {client && <Charts client={client} rRef={config.control.Rref} amber={amber}
        thermalLabel={thermal.short} didactic={config.thermalScale === 'didactic'} />}
      <footer>
        Modelo educativo y de investigación. No es un dispositivo médico ni sirve para diseñar protocolos in vivo.
        {config.thermalScale === 'didactic' && ' * ΔT escalada (modelo didáctico): exagerada unas 5 veces.'}
      </footer>
      {bench && <BenchPanel config={config} thermalLabel={thermal.full} onClose={() => setBench(false)} />}
    </div>
  );
}

/** Grupo plegable. En pantallas estrechas solo empiezan abiertos los presets. */
function Section({ title, closed = false, children }: { title: string; closed?: boolean; children: ReactNode }) {
  const [open, setOpen] = useState(() => !closed && (title === 'Presets' || !matchMedia(NARROW).matches));
  return (
    <details open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>{title}</summary>
      <div className="body">{children}</div>
    </details>
  );
}

function Slider(p: {
  label: string; unit?: string; min: number; max: number; step: number; value: number; onChange: (v: number) => void;
}) {
  return (
    <label className="slider">
      <span>{p.label}</span>
      <output>{Number(p.value.toPrecision(4))}{p.unit && <small> {p.unit}</small>}</output>
      <input type="range" min={p.min} max={p.max} step={p.step} value={p.value}
        onChange={(e) => p.onChange(Number(e.target.value))} />
    </label>
  );
}

function Scene({ client, amber }: { client: SimClient; amber: boolean }) {
  const host = useRef<HTMLDivElement>(null);
  const isAmber = useRef(amber);
  isAmber.current = amber;
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let scene: DeckScene;
    try {
      scene = new DeckScene(host.current!, () => {
        // Media de la última muestra: los pulsos cortos no se pierden entre cuadros.
        const k = client.sampleCount - 1;
        const I = k < 0 ? 0 : client.samples[(k % client.sampleCap) * SF + 3]!;
        return { I: Math.max(I, client.head[H.I]!), amber: isAmber.current };
      });
    } catch {
      setFailed(true);
      return;
    }
    const a = client.onTopology((t) => scene.setTopology(t));
    const b = client.onSpike((id) => scene.spike(id));
    return () => { a(); b(); scene.dispose(); };
  }, [client]);
  if (failed) return <p className="empty">Este navegador no ofrece WebGL. La simulación y las gráficas siguen activas.</p>;
  return <div ref={host} className="scene" role="img" aria-label="Parche cortical 3D con fibra óptica" />;
}

function Charts({ client, ...opt }: { client: SimClient; rRef: number; amber: boolean; thermalLabel: string; didactic: boolean }) {
  const cv = useRef<HTMLCanvasElement>(null);
  const latest = useRef(opt);
  latest.current = opt;
  useEffect(() => {
    let raf = 0;
    let seen = -1;
    const loop = () => {
      raf = requestAnimationFrame(loop);
      if (!cv.current) return;
      const key = client.sampleCount + cv.current.clientWidth * 1e7 + cv.current.clientHeight * 1e11;
      if (key === seen) return;
      seen = key;
      drawCharts(cv.current, client, latest.current);
    };
    loop();
    return () => cancelAnimationFrame(raf);
  }, [client]);
  return <canvas ref={cv} className="charts" role="img"
    aria-label="Raster de spikes, LFP, sincronía, irradiancia y temperatura en los últimos 4 segundos" />;
}

function Telemetry({ client, config, thermal, topology }: {
  client: SimClient; config: RunConfig; thermal: { short: string; full: string }; topology: Topology | null;
}) {
  const [, refresh] = useState(0);
  const tick = useCallback(() => refresh((x) => x + 1), []);
  useEffect(() => {
    const id = setInterval(tick, 125);
    return () => clearInterval(id);
  }, [tick]);
  const h = client.head;
  const R = h[H.R]!;
  const dT = h[H.dT]!;
  // Máximo reciente, no el valor instantáneo: así no se pierden cruces entre refrescos.
  const status = statusOf(client.maxRecentR(STATUS_WINDOW), h[H.storm] === 1);
  const crisis = status === 'Hipersincronía';
  const heat = dT >= PARAMS.thermal.max * 0.98 ? 'coral' : dT > PARAMS.thermal.warn ? 'amber' : '';
  return (
    <aside className="telemetry">
      <p className={`status ${crisis ? 'coral' : status === 'Nominal' ? 'cyan' : 'amber'}`}
        title={`Hipersincronía: R superó ${PARAMS.metrics.Rcrisis} en los últimos ${STATUS_WINDOW} ms. ` +
          'Tormenta contenida: tormenta activa y R por debajo. Nominal: el resto.'}>{status}</p>
      <dl>
        <Item k="Tiempo" v={(h[H.t]! / 1000).toFixed(2)} u="s" />
        <Item k="Sincronía R" v={R.toFixed(2)} c={R > PARAMS.metrics.Rcrisis ? 'coral' : 'cyan'} />
        <Item k="Tasa E" v={h[H.rateE]!.toFixed(1)} u="Hz" />
        <Item k="Tasa I" v={h[H.rateI]!.toFixed(1)} u="Hz" />
        <Item k="LFP" title="LFP sintético: corrientes sinápticas filtradas, en unidades arbitrarias" v={h[H.lfp]!.toFixed(1)} u="u.a." />
        <Item k="Irradiancia" v={h[H.I]!.toFixed(2)} u="mW/mm²" />
        <Item k="Energía" v={h[H.energy]!.toFixed(2)} u="mJ/mm²" />
        <Item k={thermal.short} title={thermal.full} v={dT.toFixed(3)} u="°C" c={heat} />
        <Item k="Latencia" title="Tiempo de cálculo del controlador por paso" v={h[H.latency]!.toFixed(2)} u="ms" />
        <Item k="Velocidad" title="Tiempo simulado entre tiempo real" v={h[H.rate]!.toFixed(2)} u="×" />
        <Item k={config.opsin === 'chr2_pv' ? 'Cobertura PV+' : 'Cobertura E'}
          title={`Fracción con luz suficiente para igualar la reobase (≥ ${topology?.coverage.threshold.toPrecision(2) ?? '–'} mW/mm² locales) a ${PARAMS.optics.Imax} mW/mm² en la punta`}
          v={topology ? (100 * topology.coverage.fraction).toFixed(0) : '–'} u="%" />
      </dl>
      <p className="note">I(t) es la irradiancia media en la punta de la fibra.</p>
    </aside>
  );
}

function Item({ k, v, u, c = '', title }: { k: string; v: string; u?: string; c?: string; title?: string }) {
  return <div title={title}><dt>{k}</dt><dd className={c}>{v}{u && <small> {u}</small>}</dd></div>;
}
