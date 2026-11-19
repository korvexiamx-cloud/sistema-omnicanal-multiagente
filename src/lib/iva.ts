import { IVA_RATE, ivaCents } from "@/lib/usage-charge";

/** IVA de México. Los precios de los planes se capturan SIN IVA; el cobro en línea y las pantallas suman este porcentaje. */
export { IVA_RATE, ivaCents };

export const withIvaCents = (cents: number): number => cents + ivaCents(cents);

/** «$599.00 + IVA = $694.84» para un precio sin IVA en centavos. */
export function priceWithIvaLabel(cents: number, currency: string): string {
  const f = (c: number) => new Intl.NumberFormat("es-MX", { style: "currency", currency: currency || "MXN" }).format(c / 100);
  return `${f(cents)} + IVA = ${f(withIvaCents(cents))}`;
}
