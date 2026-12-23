/** Modelo térmico de primer orden, fenomenológico y didáctico (no clínico). */
export class Thermal {
  dT = 0;

  /** Solución exacta con I constante: dΔT/dt = (κI - ΔT)/τ. */
  step(I: number, dt: number, kappa: number, tau: number): void {
    const a = Math.exp(-dt / tau);
    this.dT = this.dT * a + kappa * I * (1 - a);
  }
}

/** Irradiancia constante máxima durante `dt` que deja ΔT ≤ dTmax. */
export function thermalCap(dT: number, dt: number, kappa: number, tau: number, dTmax: number): number {
  const a = Math.exp(-dt / tau);
  return Math.max(0, (dTmax - dT * a) / (kappa * (1 - a)));
}
