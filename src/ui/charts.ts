import { PARAMS } from '../sim/params.ts';
import { SF } from '../worker/protocol.ts';
import type { SimClient } from './SimClient.ts';
import { C } from './theme.ts';

const WINDOW = 4000; // ms simulados visibles
const GUTTER = 44;
const AXIS = 18; // alto del eje de tiempo
const FONT = '11px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';

export interface ChartOptions { rRef: number; amber: boolean; thermalLabel: string; didactic: boolean }

interface Strip {
  label: string;
  field: number;
  range: (lo: number, hi: number) => [number, number];
  color: string;
  marks?: { y: number; color: string; text: string; below?: boolean }[];
  weight: number;
}

/** Dibuja raster, LFP, R, I y ΔT en un único canvas, alineados en el tiempo. */
export function drawCharts(cv: HTMLCanvasElement, sim: SimClient, opt: ChartOptions): void {
  const dpr = Math.min(3, devicePixelRatio || 1);
  const W = cv.clientWidth;
  const Ht = cv.clientHeight;
  if (W < 10 || Ht < 10) return;
  if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(Ht * dpr)) {
    cv.width = Math.round(W * dpr);
    cv.height = Math.round(Ht * dpr);
  }
  const g = cv.getContext('2d')!;
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, W, Ht);
  g.font = FONT;
  g.lineWidth = 1;

  const S = sim.samples;
  const n = Math.min(sim.sampleCount, sim.sampleCap);
  const idx = (k: number) => ((sim.sampleCount - n + k) % sim.sampleCap) * SF;
  const tEnd = Math.max(WINDOW, n ? S[idx(n - 1)]! : 0);
  const t0 = tEnd - WINDOW;
  let first = 0;
  while (first < n && S[idx(first)]! < t0) first++;
  const X = (t: number) => GUTTER + ((t - t0) / WINDOW) * (W - GUTTER - 6);

  const th = PARAMS.thermal;
  // Techo de ΔT: 1.8 °C escalada; en escala física, algo más que el máximo alcanzable.
  const top = opt.didactic ? 1.8 : Math.ceil(th.kappa.physical * PARAMS.optics.Imax * 11) / 10;
  const strips: Strip[] = [
    { label: 'LFP u.a.', field: 1, range: (_l, h) => [0, Math.max(20, h * 1.05)], color: C.text, weight: 1 },
    { label: 'R(t)', field: 2, range: () => [0, 1], color: C.cyan, weight: 1.7, marks: [
      { y: opt.rRef, color: C.text, text: `R_ref ${opt.rRef}`, below: opt.rRef <= PARAMS.metrics.Rcrisis },
      { y: PARAMS.metrics.Rcrisis, color: C.coral, text: `crisis ${PARAMS.metrics.Rcrisis}`, below: opt.rRef > PARAMS.metrics.Rcrisis }] },
    { label: 'I mW/mm²', field: 3, range: () => [0, PARAMS.optics.Imax], color: opt.amber ? C.amber : C.cyan, weight: 1 },
    { label: `${opt.thermalLabel} °C${opt.didactic ? '' : ` · aviso (${th.warn} °C) fuera de escala`}`, field: 4,
      range: (_l, h) => [0, Math.max(top, h * 1.1)], color: C.text, weight: 1.4, marks: [
      { y: th.warn, color: C.amber, text: `aviso ${th.warn.toFixed(1)}`, below: true },
      { y: th.max, color: C.coral, text: `ΔT máx. ${th.max}`, below: true }] },
  ];
  const gap = 5;
  const rasterWeight = 1.9;
  const unit = (Ht - AXIS - gap * strips.length) / (rasterWeight + strips.reduce((s, x) => s + x.weight, 0));

  const frame = (y: number, h: number, label: string) => {
    g.strokeStyle = C.line;
    g.strokeRect(GUTTER + 0.5, Math.round(y) + 0.5, W - GUTTER - 7, Math.round(h) - 1);
    g.fillStyle = C.text;
    g.textAlign = 'left';
    g.textBaseline = 'top';
    g.fillText(label, GUTTER + 5, y + 3);
  };

  // Raster: E abajo, I arriba
  let y = 0;
  const hR = unit * rasterWeight;
  const topo = sim.topology;
  if (topo) {
    const total = Math.min(sim.spikeCount, sim.spikeCap);
    for (const kind of [0, 1]) {
      g.fillStyle = kind ? C.cyan : C.exc;
      for (let k = 1; k <= total; k++) {
        const at = (sim.spikeCount - k) % sim.spikeCap;
        const t = sim.spikeT[at]!;
        if (t < t0 - 50) break;
        const id = sim.spikeId[at]!;
        if (t < t0 || (id >= topo.nE ? 1 : 0) !== kind) continue;
        g.fillRect(X(t), y + hR - 1 - ((id + 1) / topo.n) * (hR - 2), 1.2, 1.2);
      }
    }
    g.textAlign = 'right';
    g.textBaseline = 'middle';
    g.fillStyle = C.exc;
    g.fillText('E', GUTTER - 6, y + hR * 0.6);
    g.fillStyle = C.cyan;
    g.fillText('I', GUTTER - 6, y + hR * 0.1);
  }
  frame(y, hR, '');
  y += hR + gap;

  for (const s of strips) {
    const h = unit * s.weight;
    let lo = Infinity;
    let hi = -Infinity;
    for (let k = first; k < n; k++) {
      const v = S[idx(k) + s.field]!;
      if (v < lo) lo = v;
      if (v > hi) hi = v;
    }
    const [a, b] = s.range(lo, hi);
    const Y = (v: number) => y + h - 2 - ((Math.min(b, Math.max(a, v)) - a) / (b - a)) * (h - 4);
    for (const m of s.marks ?? []) {
      if (m.y > b) continue;
      g.strokeStyle = m.color;
      g.globalAlpha = 0.7;
      g.setLineDash([3, 4]);
      g.beginPath();
      g.moveTo(GUTTER, Math.round(Y(m.y)) + 0.5);
      g.lineTo(W - 7, Math.round(Y(m.y)) + 0.5);
      g.stroke();
      g.setLineDash([]);
      g.globalAlpha = 1;
    }
    g.strokeStyle = s.color;
    g.beginPath();
    for (let k = first; k < n; k++) {
      const o = idx(k);
      if (k === first) g.moveTo(X(S[o]!), Y(S[o + s.field]!));
      else g.lineTo(X(S[o]!), Y(S[o + s.field]!));
    }
    g.stroke();
    frame(y, h, s.label);
    // Etiquetas sobre la señal, con fondo para que se lean siempre.
    g.textAlign = 'right';
    g.textBaseline = 'middle';
    for (const m of s.marks ?? []) {
      if (m.y > b) continue;
      const w = g.measureText(m.text).width;
      const ty = Y(m.y) + (m.below ? 8 : -8);
      g.fillStyle = 'rgb(5 8 13 / 0.8)';
      g.fillRect(W - 16 - w, ty - 6, w + 6, 12);
      g.fillStyle = m.color;
      g.fillText(m.text, W - 13, ty);
    }
    g.fillStyle = C.text;
    g.textAlign = 'right';
    g.textBaseline = 'top';
    g.fillText(b >= 10 ? b.toFixed(0) : b.toFixed(1), GUTTER - 6, y + 1);
    g.textBaseline = 'bottom';
    g.fillText(a.toFixed(0), GUTTER - 6, y + h);
    y += h + gap;
  }

  // Eje de tiempo común, en segundos simulados
  y -= gap;
  g.strokeStyle = C.dim;
  g.fillStyle = C.text;
  g.textBaseline = 'top';
  const every = W < 520 ? 1000 : 500;
  for (let t = Math.ceil(t0 / every) * every; t <= tEnd; t += every) {
    const x = Math.round(X(t)) + 0.5;
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x, y + 4);
    g.stroke();
    g.textAlign = x > W - 24 ? 'right' : x < GUTTER + 14 ? 'left' : 'center';
    g.fillText((t / 1000).toFixed(1), x > W - 24 ? W - 6 : x < GUTTER + 14 ? x + 1 : x, y + 6);
  }
  g.textAlign = 'right';
  g.fillText('t (s)', GUTTER - 6, y + 6);
}
