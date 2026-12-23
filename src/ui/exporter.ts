import { PARAMS } from '../sim/params.ts';
import { SAMPLE_FIELDS, SF, type FromSim } from '../worker/protocol.ts';

type Run = Extract<FromSim, { type: 'export' }>;
const rows = (r: Run) =>
  Array.from({ length: r.samples.length / SF }, (_, k) => Array.from(r.samples.subarray(k * SF, (k + 1) * SF)));

/** La configuración corresponde al momento de exportar; los cambios en vivo no se registran. */
export const toJson = (r: Run): string => JSON.stringify({
  app: 'neuro-deck', config: r.config, params: PARAMS, truncated: r.truncated, fields: SAMPLE_FIELDS, samples: rows(r),
});

export const toCsv = (r: Run): string =>
  [SAMPLE_FIELDS.join(','), ...rows(r).map((x) => x.map((v) => Number(v.toPrecision(7))).join(','))].join('\n');

export function download(name: string, text: string, type: string): void {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
