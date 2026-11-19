/** Ajustes de la prueba de autoservicio (solo los días; la prueba no regala consumo de IA). PURO y probado; se guardan en `server/platform/trial-config.ts`. */

export type TrialConfig = { days: number };

export const DEFAULT_TRIAL_CONFIG: TrialConfig = { days: 7 };

/** Valida lo guardado o recibido; lo inválido vuelve al valor por defecto de ese campo. */
export function cleanTrialConfig(input: unknown): TrialConfig {
  const o = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
  const days = typeof o.days === "number" ? o.days : NaN;
  return {
    days: Number.isInteger(days) && days >= 1 && days <= 90 ? days : DEFAULT_TRIAL_CONFIG.days,
  };
}
