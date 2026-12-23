/** Benchmark de los 4 modos con semillas pareadas. Genera docs/benchmark-report.md. */
import { writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { fileURLToPath } from 'node:url';
import { isMainThread, parentPort, Worker } from 'node:worker_threads';
import { makeConfig, MODES, runExperiment, type Metrics } from '../src/sim/experiment.ts';
import { cloneParams, PARAMS, type Mode, type OpsinKind } from '../src/sim/params.ts';

const SEEDS = Array.from({ length: 12 }, (_, i) => 101 + i);
const OPSINS: OpsinKind[] = ['chr2_pv', 'amber_e'];
/**
 * Controles de Open-Loop con la energía media de PID y MPC: igualada en toda la corrida
 * o solo durante la crisis. El segundo gasta más en total, porque no sabe cuándo apagar.
 */
const MATCHED = { freq: 40, width: 12.5 };
/** Ciclo mayor: con 12.5 ms, la opsina ámbar necesitaría más de Imax. */
const MATCHED_CRISIS = { freq: 40, width: 20 };
type Key = Mode | 'matched' | 'matchedCrisis';
const KEYS: Key[] = ['off', 'open', 'matched', 'matchedCrisis', 'pid', 'mpc'];
interface Job { mode: Mode; seed: number; opsin: OpsinKind; irradiance?: number; key?: Key }
type Row = Metrics & { opsin: OpsinKind; key: Key; irradiance: number };

const NAMES: Record<Key, string> = { off: 'OFF', open: 'Open-Loop', matched: 'Open-Loop (energía total igualada)', matchedCrisis: 'Open-Loop (energía en crisis igualada)', pid: 'PID', mpc: 'MPC' };

if (!isMainThread) {
  parentPort!.on('message', (j: Job) => {
    const p = cloneParams();
    if (j.irradiance !== undefined) p.control.open = { ...(j.key === 'matchedCrisis' ? MATCHED_CRISIS : MATCHED), irradiance: j.irradiance };
    const m = runExperiment(makeConfig(j.mode, j.seed, j.opsin, 'didactic', p), () => performance.now());
    const key: Key = j.key ?? j.mode;
    parentPort!.postMessage({ ...m, opsin: j.opsin, key, irradiance: j.irradiance ?? 0 } satisfies Row);
  });
} else {
  const t0 = performance.now();
  const rows: Row[] = [];
  await runAll(OPSINS.flatMap((opsin) =>
    SEEDS.flatMap((seed) => MODES.map((mode) => ({ mode, seed, opsin })))), rows);
  const duty = (x: typeof MATCHED) => (x.freq * x.width) / 1000;
  await runAll(OPSINS.flatMap((opsin) => {
    const closed = rows.filter((r) => r.opsin === opsin && (r.key === 'pid' || r.key === 'mpc'));
    const mean = (f: (r: Row) => number) => closed.reduce((s, r) => s + f(r), 0) / closed.length;
    const levels: [Key, number][] = [
      ['matched', mean((r) => r.energy) / ((PARAMS.metrics.duration / 1000) * duty(MATCHED))],
      ['matchedCrisis', mean((r) => r.energyCrisis) / ((PARAMS.storm.duration / 1000) * duty(MATCHED_CRISIS))],
    ];
    return levels.flatMap(([key, irradiance]) => {
      if (irradiance > PARAMS.optics.Imax) throw new Error(`${key}: ${irradiance} supera Imax`);
      return SEEDS.map((seed) => ({ mode: 'open' as Mode, seed, opsin, irradiance, key }));
    });
  }), rows);
  report(rows);
  console.log(`\n${rows.length} corridas en ${((performance.now() - t0) / 1000).toFixed(1)} s`);
}

async function runAll(jobs: Job[], rows: Row[]): Promise<void> {
  const count = Math.max(1, Math.min(6, availableParallelism() - 2));
  await Promise.all(Array.from({ length: count }, () => new Promise<void>((done, fail) => {
    const w = new Worker(fileURLToPath(import.meta.url));
    const next = () => {
      const j = jobs.shift();
      if (j) w.postMessage(j);
      else void w.terminate().then(() => done());
    };
    w.on('message', (r: Row) => { rows.push(r); next(); });
    w.on('error', fail);
    next();
  })));
}

function stats(x: number[]): string {
  const m = x.reduce((a, b) => a + b, 0) / x.length;
  const sd = Math.sqrt(x.reduce((a, b) => a + (b - m) ** 2, 0) / Math.max(1, x.length - 1));
  const digits = Math.abs(m) >= 10 ? 1 : Math.abs(m) >= 1 || m === 0 ? 2 : 3;
  return `${m.toFixed(digits)} ± ${sd.toFixed(digits)}`;
}

function report(rows: Row[]): void {
  const p = PARAMS;
  const out: string[] = [
    '# Informe de benchmark', '',
    'Generado por `npm run bench`. No editar a mano.', '',
    `- ${SEEDS.length} semillas pareadas (${SEEDS[0]}–${SEEDS.at(-1)}); media ± desviación estándar muestral.`,
    `- ${p.metrics.duration / 1000} s simulados; tormenta de ${p.storm.start / 1000} a ${
      (p.storm.start + p.storm.duration) / 1000} s (GABA ×${p.storm.inhibition}, E→E ×${p.storm.excitation}).`,
    `- Consigna R_ref = ${p.control.Rref}; umbral de crisis R = ${p.metrics.Rcrisis}. Open-Loop: ${p.control.open.freq} Hz, ${p.control.open.width} ms, ${
      p.control.open.irradiance} mW/mm², encendido toda la corrida.`,
    '- ΔT escalada (modelo didáctico). Energía e irradiancia referidas a la punta de la fibra.',
    '- El tiempo hasta supresión va desde que R supera el umbral de crisis hasta que queda por debajo al menos ' +
      `${p.metrics.sustain} ms; solo promedia las corridas suprimidas. Puede haber recaídas: las recoge la columna «Sobre umbral».`,
    `- «Igualada»: ${MATCHED.freq} Hz, ${MATCHED.width} ms (total) o ${MATCHED_CRISIS.width} ms (en crisis) durante toda la corrida, con la irradiancia que iguala la energía media de PID y MPC en ese periodo.`,
    '- «I en reposo» es la irradiancia media antes de la tormenta: luz gastada sin necesidad.',
    '- χ es una medida de sincronía basada en voltaje que ningún controlador ve.',
    '- La latencia es tiempo real, medida con varias corridas en paralelo.', ''];
  for (const opsin of OPSINS) {
    const sub = rows.filter((r) => r.opsin === opsin);
    const by = (m: Key) => sub.filter((r) => r.key === m).sort((a, b) => a.seed - b.seed);
    out.push(`## ${opsin === 'chr2_pv' ? 'ChR2 en interneuronas PV+ (470 nm)' : 'Opsina inhibitoria en excitatorias (ámbar)'}`, '');
    const cov = by('off').map((r) => r.coverage);
    out.push(`Cobertura óptica a I_max = ${p.optics.Imax} mW/mm²: ${stats(cov.map((c) => 100 * c.fraction))} % de la población diana ` +
      `recibe irradiancia útil (≥ ${cov[0]!.threshold.toPrecision(2)} mW/mm² locales, la que iguala la reobase); ` +
      `mediana local ${stats(cov.map((c) => c.medianAtMax))} mW/mm².`, '');
    out.push('| Modo | R en crisis | χ en crisis | Suprimidas | Sobre umbral (% tiempo) | Tiempo hasta supresión (ms) | Tasa E (Hz) | E calladas (%) | Energía total (mJ/mm²) | Energía en crisis (mJ/mm²) | I en reposo (mW/mm²) | Pico ΔT (°C) | Latencia (ms) |',
      '|---|---|---|---|---|---|---|---|---|---|---|---|---|');
    for (const m of KEYS) {
      const r = by(m);
      const ok = r.filter((x) => x.suppression !== null);
      out.push(`| ${NAMES[m]} | ${stats(r.map((x) => x.meanR))} | ${stats(r.map((x) => x.chi))} | ${ok.length}/${r.length} | ${stats(r.map((x) => x.above))} | ${
        ok.length ? stats(ok.map((x) => x.suppression!)) : 'no suprimida'} | ${stats(r.map((x) => x.rateE))} | ${
        stats(r.map((x) => x.silent))} | ${stats(r.map((x) => x.energy))} | ${stats(r.map((x) => x.energyCrisis))} | ${stats(r.map((x) => x.idleI))} | ${stats(r.map((x) => x.peakDT))} | ${
        stats(r.map((x) => x.latencyMean))} |`);
    }
    out.push('', `Tasa E basal, antes de la crisis: ${stats(by('off').map((x) => x.rateEBase))} Hz.`, '',
      'Diferencias pareadas por semilla (negativo = el primero es menor):', '',
      '| Comparación | ΔR | Δχ | ΔEnergía total | ΔEnergía en crisis |', '|---|---|---|---|---|');
    const pairs: [Key, Key][] = [['pid', 'off'], ['mpc', 'off'], ['pid', 'open'], ['mpc', 'open'], ['pid', 'matched'], ['mpc', 'matched'],
      ['pid', 'matchedCrisis'], ['mpc', 'matchedCrisis'], ['mpc', 'pid']];
    for (const [a, b] of pairs) {
      const A = by(a);
      const B = by(b);
      const d = (f: (m: Metrics) => number) => stats(A.map((x, i) => f(x) - f(B[i]!)));
      out.push(`| ${NAMES[a]} − ${NAMES[b]} | ${d((x) => x.meanR)} | ${d((x) => x.chi)} | ${d((x) => x.energy)} | ${d((x) => x.energyCrisis)} |`);
    }
    out.push('');
  }
  const bad = rows.filter((r) => !r.finite).length;
  out.push(`Corridas con valores no finitos: ${bad} de ${rows.length}. Máximo de g·dt: ${
    Math.max(...rows.map((r) => r.maxGdt)).toFixed(2)} (RK4 subdivide a partir de ${p.neuron.maxGdt}).`, '');
  writeFileSync('docs/benchmark-report.md', out.join('\n'));
  console.log(out.join('\n'));
}
