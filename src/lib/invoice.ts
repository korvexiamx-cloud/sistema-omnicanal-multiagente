import type { PaymentInfo, ReceiptOptions } from "@/lib/receipt-options";

/**
 * Facturador. Vive en `lib/` porque el formulario calcula los totales en vivo
 * en el cliente y el servidor los recalcula con esta misma función: el total
 * que se guarda nunca viene del navegador.
 *
 * Todo en CENTAVOS ENTEROS (ver lib/money.ts).
 */

export const INVOICE_DOC_TYPES = ["recibo", "factura", "cotizacion"] as const;
export type InvoiceDocType = (typeof INVOICE_DOC_TYPES)[number];

export const INVOICE_DOC_LABEL: Record<InvoiceDocType, string> = {
  recibo: "Recibo",
  factura: "Factura",
  cotizacion: "Cotización",
};

/** Nombre de archivo sin espacios ni símbolos ni extensión: «Cotizacion-COT-0007». */
export function invoiceFileBase(inv: { docType: InvoiceDocType; number: string }): string {
  const label = INVOICE_DOC_LABEL[inv.docType].normalize("NFD").replace(/[̀-ͯ]/g, "");
  return `${label}-${inv.number.replace(/[^A-Za-z0-9_-]+/g, "")}`;
}

export const INVOICE_STATUSES = ["pendiente", "pagada", "cancelada"] as const;
export type InvoiceStatus = (typeof INVOICE_STATUSES)[number];

export const INVOICE_STATUS_LABEL: Record<InvoiceStatus, string> = {
  pendiente: "Pendiente",
  pagada: "Pagada",
  cancelada: "Cancelada",
};

export type InvoiceItem = {
  description: string;
  quantity: number;
  unitCents: number;
  /** Artículo del Catálogo de donde salió la línea: su foto acompaña al concepto en la hoja y en el PDF. */
  catalogItemId?: string | null;
};

/** Hasta cuántas fotos propias lleva un documento. */
export const MAX_INVOICE_IMAGES = 4;

type InvoiceTotals = {
  subtotalCents: number;
  discountCents: number;
  taxCents: number;
  totalCents: number;
};

export function lineTotalCents(item: Pick<InvoiceItem, "quantity" | "unitCents">): number {
  return Math.round(item.quantity * item.unitCents);
}

/** Descuento topado al subtotal; IVA sobre el subtotal ya descontado. */
export function computeTotals(
  items: Pick<InvoiceItem, "quantity" | "unitCents">[],
  discountCents: number,
  taxRateBp: number
): InvoiceTotals {
  const subtotalCents = items.reduce((acc, i) => acc + lineTotalCents(i), 0);
  const discount = Math.min(Math.max(0, Math.round(discountCents)), subtotalCents);
  const base = subtotalCents - discount;
  const taxCents = Math.round((base * Math.max(0, taxRateBp)) / 10000);
  return { subtotalCents, discountCents: discount, taxCents, totalCents: base + taxCents };
}

/** "FAC-0007": prefijo opcional + folio con ceros a la izquierda. */
export function formatInvoiceNumber(prefix: string, folio: number): string {
  const p = prefix.trim();
  return `${p ? `${p}-` : ""}${String(folio).padStart(4, "0")}`;
}

export type InvoiceIssuerDto = {
  businessName: string;
  legalName: string;
  taxId: string;
  address: string;
  phone: string;
  email: string;
  website: string;
  accentColor: string;
  paymentInstructions: string;
  footerNote: string;
  /** Opciones opcionales del resumen de pago (régimen fiscal, sucursal, términos…). */
  extras?: ReceiptOptions;
};

export type InvoiceProfileDto = InvoiceIssuerDto & {
  logoDataUrl: string | null;
  folioPrefix: string;
  nextFolio: number;
  currency: string;
  defaultTaxRateBp: number;
  /** Emitir un recibo automáticamente al procesarse un pago (apagado por defecto). */
  autoReceiptOnPayment: boolean;
  /** Opciones opcionales del «Resumen del pago» (régimen fiscal, sucursal, términos…). */
  receiptOptions: ReceiptOptions;
};

export type InvoiceDto = {
  id: string;
  folio: number;
  number: string;
  docType: InvoiceDocType;
  status: InvoiceStatus;
  clientName: string;
  clientTaxId: string;
  clientEmail: string;
  clientPhone: string;
  clientAddress: string;
  issueDate: string;
  dueDate: string | null;
  currency: string;
  items: InvoiceItem[];
  /** Fotos del documento, en orden (se ven por `/api/invoices/images/[assetId]`). */
  images: { assetId: string }[];
  discountCents: number;
  taxRateBp: number;
  subtotalCents: number;
  taxCents: number;
  totalCents: number;
  paymentMethod: string;
  notes: string;
  /** Datos del pago (fecha, referencia, abono, quién atendió); null = no se capturaron. */
  paymentInfo: PaymentInfo | null;
  issuer: InvoiceIssuerDto;
  /** Contacto ligado (null: documento viejo o capturado a mano). */
  contactId: string | null;
  /** Miembro del equipo responsable de la cotización o la venta (null: sin responsable). */
  responsibleUserId: string | null;
  createdAt: string;
};
