import { z } from "zod";

/**
 * Datos OPCIONALES para que un recibo o factura sea un resumen completo de un pago. Todo arranca vacío/apagado y lo
 * vacío NO se muestra: un negocio que no llena nada ve sus documentos igual que siempre.
 *
 *  - Opciones de la marca (`ReceiptOptions`, en «Mi marca»): régimen fiscal, sucursal, redes, mensaje de agradecimiento,
 *    términos/garantía, quién atiende por defecto y el interruptor del bloque «Resumen del pago».
 *  - Datos del pago de un documento (`PaymentInfo`): fecha de pago, referencia, importe pagado (abono) y quién atendió.
 *
 * Módulo puro: lo usan la API, la hoja del documento y las pruebas.
 */

export const receiptOptionsSchema = z.object({
  fiscalRegime: z.string().trim().max(120).default(""),
  branch: z.string().trim().max(120).default(""),
  social: z.string().trim().max(300).default(""),
  thankYou: z.string().trim().max(300).default(""),
  terms: z.string().trim().max(800).default(""),
  /** «Atendió» por defecto cuando el documento no trae quién fue. */
  signer: z.string().trim().max(120).default(""),
  /** Mostrar el bloque «Resumen del pago» (estado, fecha, forma, referencia, importe pagado y saldo). */
  showPaymentSummary: z.boolean().default(false),
});
export type ReceiptOptions = z.infer<typeof receiptOptionsSchema>;

export const EMPTY_RECEIPT_OPTIONS: ReceiptOptions = receiptOptionsSchema.parse({});

/** Lo guardado, o los valores vacíos si no hay nada (o está roto). */
export function parseReceiptOptions(raw: unknown): ReceiptOptions {
  const r = receiptOptionsSchema.safeParse(raw ?? {});
  return r.success ? r.data : EMPTY_RECEIPT_OPTIONS;
}

export const paymentInfoSchema = z.object({
  /** Día en que se pagó (AAAA-MM-DD). */
  paidAt: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  /** Folio de la operación, referencia bancaria o ID del cobro. */
  reference: z.string().trim().max(120).optional(),
  /** Lo que ya se pagó (abono/anticipo); sin él, un documento pagado se toma como pagado por completo. */
  amountPaidCents: z.number().int().min(0).max(100_000_000_000).optional(),
  attendedBy: z.string().trim().max(120).optional(),
});
export type PaymentInfo = z.infer<typeof paymentInfoSchema>;

export function parsePaymentInfo(raw: unknown): PaymentInfo | null {
  if (!raw || typeof raw !== "object") return null;
  const r = paymentInfoSchema.safeParse(raw);
  if (!r.success) return null;
  const d = r.data;
  return d.paidAt || d.reference || d.amountPaidCents !== undefined || d.attendedBy ? d : null;
}

type SummaryRow = { label: string; value: string };

/**
 * Filas del bloque «Resumen del pago». Solo trae lo que hay: fecha, forma y referencia vacías no salen. Una cotización
 * no es un pago, así que no lleva resumen. Dinero ya formateado por `money`.
 */
export function paymentSummaryRows(input: {
  docType: "recibo" | "factura" | "cotizacion";
  status: "pendiente" | "pagada" | "cancelada";
  totalCents: number;
  paymentMethod: string;
  paymentInfo: PaymentInfo | null;
  options: ReceiptOptions;
  issueDateIso: string;
  money: (cents: number) => string;
  formatDay: (iso: string) => string;
}): SummaryRow[] {
  if (!input.options.showPaymentSummary || input.docType === "cotizacion") return [];
  const info = input.paymentInfo;
  const rows: SummaryRow[] = [];
  const statusLabel = input.status === "pagada" ? "Pagada" : input.status === "cancelada" ? "Cancelada" : "Pendiente de pago";
  rows.push({ label: "Estado", value: statusLabel });
  if (input.status === "pagada") {
    rows.push({ label: "Fecha de pago", value: input.formatDay(info?.paidAt ? `${info.paidAt}T12:00:00` : input.issueDateIso) });
  }
  if (input.paymentMethod.trim()) rows.push({ label: "Forma de pago", value: input.paymentMethod.trim() });
  if (info?.reference) rows.push({ label: "Referencia", value: info.reference });
  const paid = info?.amountPaidCents ?? (input.status === "pagada" ? input.totalCents : undefined);
  if (paid !== undefined) {
    rows.push({ label: "Importe pagado", value: input.money(Math.min(paid, input.totalCents)) });
    const balance = input.totalCents - paid;
    if (input.status !== "cancelada" && balance > 0) rows.push({ label: "Saldo pendiente", value: input.money(balance) });
  }
  const who = info?.attendedBy?.trim() || input.options.signer.trim();
  if (who) rows.push({ label: "Atendió", value: who });
  return rows;
}
