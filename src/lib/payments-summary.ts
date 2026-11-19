/**
 * Cuentas de la pantalla de Pagos: links de cobro (Stripe) + pagos manuales (efectivo, transferencia…). Un pago manual
 * ya está pagado por definición. «Cobrado» solo suma lo que comparte moneda con el primer pago: sumar MXN con USD
 * mentiría, así que lo de otra moneda se cuenta aparte y se dice en pantalla.
 */
type SummaryLink = { status: "created" | "paid" | "cancelled"; amountCents: number; currency: string };
type SummaryManual = { amountCents: number; currency: string };

export function summarizePayments(
  links: readonly SummaryLink[],
  manuals: readonly SummaryManual[]
): {
  total: number;
  pagados: number;
  pendientes: number;
  cobradoCents: number;
  currency: string;
  /** Pagos cobrados en una moneda distinta a la del total (no suman). */
  otherCurrency: number;
} {
  const paid: { amountCents: number; currency: string }[] = [
    ...links.filter((l) => l.status === "paid"),
    ...manuals,
  ];
  const currency = paid[0]?.currency ?? "MXN";
  let cobradoCents = 0;
  let otherCurrency = 0;
  for (const p of paid) {
    if (p.currency === currency) cobradoCents += p.amountCents;
    else otherCurrency += 1;
  }
  return {
    total: links.length + manuals.length,
    pagados: paid.length,
    pendientes: links.filter((l) => l.status === "created").length,
    cobradoCents,
    currency,
    otherCurrency,
  };
}

export const MANUAL_PAYMENT_METHODS = ["efectivo", "transferencia", "tarjeta", "otro"] as const;
export type ManualPaymentMethod = (typeof MANUAL_PAYMENT_METHODS)[number];

export const MANUAL_PAYMENT_METHOD_LABEL: Record<ManualPaymentMethod, string> = {
  efectivo: "Efectivo",
  transferencia: "Transferencia",
  tarjeta: "Tarjeta (terminal)",
  otro: "Otro",
};

/** Tope de adelanto de la fecha de pago: un día (por zonas horarias); más allá es un error de captura. */
export const MAX_PAID_AT_AHEAD_MS = 24 * 60 * 60 * 1000;
