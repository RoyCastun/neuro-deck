import { H, offsets, SF, type FromSim, type RunConfig, type ToSim, type Topology } from '../worker/protocol.ts';

const SAMPLE_CAP = 4096;
const SPIKE_CAP = 65536;

/** Puente con el worker. Guarda el último estado fuera de React para no re-renderizar a 60 Hz. */
export class SimClient {
  topology: Topology | null = null;
  readonly head = new Float32Array(H.size);
  v = new Float32Array(0);
  /** buffers circulares: `count` crece siempre; índice = count % capacidad */
  readonly samples = new Float32Array(SAMPLE_CAP * SF);
  sampleCount = 0;
  readonly spikeId = new Uint16Array(SPIKE_CAP);
  readonly spikeT = new Float32Array(SPIKE_CAP);
  spikeCount = 0;
  readonly sampleCap = SAMPLE_CAP;
  readonly spikeCap = SPIKE_CAP;

  private readonly worker: Worker;
  private epoch = -1;
  private readonly topoListeners = new Set<(t: Topology) => void>();
  private readonly spikeListeners = new Set<(id: number) => void>();
  private onExport: ((m: Extract<FromSim, { type: 'export' }>) => void) | null = null;

  constructor(config: RunConfig, onError: (msg: string) => void) {
    this.worker = new Worker(new URL('../worker/sim.worker.ts', import.meta.url), { type: 'module' });
    this.worker.onmessage = (ev: MessageEvent<FromSim>) => this.receive(ev.data);
    this.worker.onerror = (e) => onError(e.message || 'El worker de simulación falló');
    this.send({ type: 'init', config });
  }

  send(m: ToSim, transfer: Transferable[] = []): void {
    this.worker.postMessage(m, transfer);
  }

  dispose(): void {
    this.worker.terminate();
  }

  onTopology(f: (t: Topology) => void): () => void {
    this.topoListeners.add(f);
    if (this.topology) f(this.topology);
    return () => this.topoListeners.delete(f);
  }

  onSpike(f: (id: number) => void): () => void {
    this.spikeListeners.add(f);
    return () => this.spikeListeners.delete(f);
  }

  /** Máximo de R en los últimos `ms` simulados. */
  maxRecentR(ms: number): number {
    const at = (k: number) => (k % this.sampleCap) * SF;
    const first = Math.max(0, this.sampleCount - this.sampleCap);
    const from = this.sampleCount > 0 ? this.samples[at(this.sampleCount - 1)]! - ms : 0;
    let max = 0;
    for (let k = this.sampleCount - 1; k >= first && this.samples[at(k)]! >= from; k--) {
      max = Math.max(max, this.samples[at(k) + 2]!);
    }
    return max;
  }

  requestExport(): Promise<Extract<FromSim, { type: 'export' }>> {
    return new Promise((resolve) => {
      this.onExport = resolve;
      this.send({ type: 'export' });
    });
  }

  private receive(m: FromSim): void {
    if (m.type === 'ready') {
      this.epoch = m.epoch;
      this.topology = m.topology;
      this.v = new Float32Array(m.topology.n);
      this.head.fill(0);
      this.sampleCount = 0;
      this.spikeCount = 0;
      this.topoListeners.forEach((f) => f(m.topology));
    } else if (m.type === 'export') {
      this.onExport?.(m);
      this.onExport = null;
    } else {
      if (m.epoch === this.epoch) this.unpack(new Float32Array(m.buffer));
      if (m.epoch === this.epoch) this.send({ type: 'recycle', buffer: m.buffer }, [m.buffer]);
    }
  }

  private unpack(f: Float32Array): void {
    const o = offsets(this.v.length);
    this.head.set(f.subarray(0, H.size));
    this.v.set(f.subarray(o.v, o.samples));
    const nS = f[H.samples]!;
    for (let k = 0; k < nS; k++) {
      const src = o.samples + k * SF;
      this.samples.set(f.subarray(src, src + SF), (this.sampleCount++ % SAMPLE_CAP) * SF);
    }
    const nK = f[H.spikes]!;
    for (let k = 0; k < nK; k++) {
      const id = f[o.spikes + 2 * k]!;
      const at = this.spikeCount++ % SPIKE_CAP;
      this.spikeId[at] = id;
      this.spikeT[at] = f[o.spikes + 2 * k + 1]!;
      this.spikeListeners.forEach((l) => l(id));
    }
  }
}
