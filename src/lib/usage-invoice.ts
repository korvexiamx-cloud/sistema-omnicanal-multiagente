import { withIvaCents } from "@/lib/iva";
import { MIN_CHARGE_CENTS } from "@/lib/usage-charge";

/**
 * La línea «Consumo de IA y voz» que se suma a una factura de Stripe. PURA y probada.
 * Se manda el consumo ya multiplicado y ANTES de IVA, en pesos y en dólares; aquí se elige la moneda de la factura y se
 * le suma el IVA como a la mensualidad. Otra moneda no se cobra (no hay tipo de cambio confiable). Por debajo del mínimo
 * no se cobra todavía: «cobrado hasta» no avanza y se acumula para la siguiente factura.
 */

export type UsageSubtotals = { subtotalMxnCents: number; subtotalUsdCents: number };

export type UsageInvoiceLine = { amountCents: number; currency: "mxn" | "usd"; description: string };

export function usageInvoiceLine(u: UsageSubtotals, invoiceCurrency: string, productName: string): UsageInvoiceLine | null {
  const currency = invoiceCurrency.toLowerCase();
  if (currency !== "mxn" && currency !== "usd") return null;
  const subtotal = currency === "mxn" ? u.subtotalMxnCents : u.subtotalUsdCents;
  if (!Number.isFinite(subtotal) || subtotal < MIN_CHARGE_CENTS) return null;
  return { amountCents: withIvaCents(subtotal), currency, description: `${productName} — Consumo de IA y voz (IVA 16% incluido)` };
}
