import type { LeadItemDto } from "@/lib/types";

/**
 * Total del historial de servicios de un contacto: suma lo que NO está cancelado y tiene monto. Si los montos están en
 * monedas distintas no se suma nada (convertir exigiría inventar un tipo de cambio), y sin ningún monto no hay total.
 * `fallbackCurrency` es la moneda del negocio, para los que se guardaron sin la suya.
 */
export function itemsTotal(
  items: readonly Pick<LeadItemDto, "status" | "amountCents" | "currency">[],
  fallbackCurrency: string
): { cents: number; currency: string; count: number } | null {
  let cents = 0;
  let count = 0;
  let currency: string | null = null;
  for (const it of items) {
    if (it.status === "cancelado" || it.amountCents === null) continue;
    const cur = it.currency ?? fallbackCurrency;
    if (currency !== null && currency !== cur) return null;
    currency = cur;
    cents += it.amountCents;
    count += 1;
  }
  return currency === null ? null : { cents, currency, count };
}
