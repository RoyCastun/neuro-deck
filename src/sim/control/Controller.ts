export interface ControlInput {
  /** ms */
  t: number;
  /** sincronía filtrada, [0, 1] */
  R: number;
  /** °C */
  dT: number;
  /** irradiancia media realmente aplicada en el periodo anterior, tras el supervisor */
  uApplied: number;
}

export interface Controller {
  /** ms entre llamadas */
  readonly period: number;
  /** Devuelve la irradiancia solicitada (mW/mm²); el supervisor la recorta después. */
  compute(x: ControlInput): number;
}
