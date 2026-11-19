/**
 * Cobro del consumo de IA y voz junto a la mensualidad. PURO y probado: nada aquí toca la base ni la red.
 *
 * El consumo (OpenAI + Fish Audio) se mide en micro-USD con tarifas de lista, se multiplica con el multiplicador de cada
 * negocio (el que ya fijal operador en el administrador), se pasa a pesos con el tipo de cambio fijo de `lib/fx.ts` y se le suma
 * el IVA de la mensualidad. Solo se cobra lo que cargó el operador: con la llave propia de un negocio de siempre (`own`) la API de
 * IA no se cobra, y la voz de Fish solo si el operador cargó esa key.
 */

/** IVA de México, igual al de los planes (`administrador/src/lib/iva.ts`). */
export const IVA_RATE = 0.16;

/** Menos de esto (centavos, antes de IVA) no se cobra todavía: se acumula para la siguiente factura. */
export const MIN_CHARGE_CENTS = 1000;

export type ChargeFactors = { ai: number; voice: number };

/** Cuánto se multiplica cada costo; 0 = no se le cobra. */
export function chargeFactors(i: {
  aiMode: "own" | "operator";
  aiMultiplier: number;
  hasFishKey: boolean;
  voiceMultiplier: number;
}): ChargeFactors {
  return {
    ai: i.aiMode === "operator" ? Math.max(1, i.aiMultiplier) : 0,
    voice: i.hasFishKey ? Math.max(1, i.voiceMultiplier) : 0,
  };
}

export type ChargeAmounts = {
  aiBilledUsd: number;
  voiceBilledUsd: number;
  /** Antes de IVA. */
  subtotalUsdCents: number;
  subtotalMxnCents: number;
};

/** Costos reales en micro-USD → lo que se le cobra, antes de IVA. */
export function chargeAmounts(i: { aiCostMicroUsd: number; fishCostMicroUsd: number; factors: ChargeFactors; usdMxnRate: number }): ChargeAmounts {
  const aiBilledUsd = (Math.max(0, i.aiCostMicroUsd) / 1e6) * i.factors.ai;
  const voiceBilledUsd = (Math.max(0, i.fishCostMicroUsd) / 1e6) * i.factors.voice;
  const totalUsd = aiBilledUsd + voiceBilledUsd;
  return {
    aiBilledUsd,
    voiceBilledUsd,
    subtotalUsdCents: Math.round(totalUsd * 100),
    subtotalMxnCents: Math.round(totalUsd * i.usdMxnRate * 100),
  };
}

export const ivaCents = (cents: number): number => Math.round(cents * IVA_RATE);
export const withIvaCents = (cents: number): number => cents + ivaCents(cents);

/** ¿Ya vale la pena cobrarlo? Por debajo del mínimo se deja acumular. */
export const shouldCharge = (subtotalCents: number): boolean => subtotalCents >= MIN_CHARGE_CENTS;
