import { PARAMS } from '../sim/params.ts';

export type Status = 'Hipersincronía' | 'Tormenta contenida' | 'Nominal';

/** Ventana (ms simulados) en la que un cruce breve del umbral sigue contando. */
export const STATUS_WINDOW = 250;

/**
 * Estado del HUD, por prioridad:
 *  1. R superó Rcrisis en alguna muestra de los últimos STATUS_WINDOW ms, haya o no tormenta;
 *  2. la ventana de tormenta está activa;
 *  3. nominal.
 */
export function statusOf(maxRecentR: number, storm: boolean): Status {
  if (maxRecentR > PARAMS.metrics.Rcrisis) return 'Hipersincronía';
  return storm ? 'Tormenta contenida' : 'Nominal';
}
