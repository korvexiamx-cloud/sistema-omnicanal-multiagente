/**
 * Cargo inicial opcional de un artículo del catálogo (setup, alta, instalación…): un pago ÚNICO, en centavos
 * enteros, además del precio recurrente. Vive en `attributes` (sin migración). Sin clave = no hay cargo inicial.
 * Archivo neutral (sin vocabulario de giro) para que el núcleo lo use sin importar el registro de secciones.
 */
export const SETUP_FEE_KEY = "cargo_inicial_centavos";

/** Cargo inicial en centavos, o null si no tiene (o trae un valor que no es un entero positivo). */
export function catalogSetupFeeCents(
  attributes: Record<string, string | number | null> | null | undefined
): number | null {
  const v = attributes?.[SETUP_FEE_KEY];
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v) : NaN;
  return Number.isInteger(n) && n > 0 ? n : null;
}

/**
 * Primer cobro combinado: cargo inicial + primera mensualidad (con oferta si la hay), con el IVA del artículo sobre
 * la suma. null si el artículo no tiene cargo inicial ni precio.
 */
export function firstPaymentCents(item: {
  priceCents: number | null;
  offerPriceCents?: number | null;
  taxRateBp?: number | null;
  attributes?: Record<string, string | number | null> | null;
}): { subtotalCents: number; totalCents: number } | null {
  const setup = catalogSetupFeeCents(item.attributes);
  if (setup == null || item.priceCents == null) return null;
  const recurring =
    item.offerPriceCents != null && item.offerPriceCents > 0 && item.offerPriceCents < item.priceCents
      ? item.offerPriceCents
      : item.priceCents;
  const subtotal = recurring + setup;
  const rate = item.taxRateBp && item.taxRateBp > 0 ? item.taxRateBp : 0;
  return { subtotalCents: subtotal, totalCents: rate ? Math.round(subtotal * (1 + rate / 10000)) : subtotal };
}
