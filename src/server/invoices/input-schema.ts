import { z } from "zod";
import { paymentInfoSchema } from "@/lib/receipt-options";
import { INVOICE_DOC_TYPES, INVOICE_STATUSES, MAX_INVOICE_IMAGES } from "@/lib/invoice";
import { CURRENCIES } from "@/lib/money";

export const invoiceInputSchema = z.object({
  docType: z.enum(INVOICE_DOC_TYPES),
  status: z.enum(INVOICE_STATUSES).default("pendiente"),
  clientName: z.string().trim().min(1, "Falta el nombre del cliente").max(160),
  clientTaxId: z.string().trim().max(40).default(""),
  clientEmail: z.string().trim().max(120).default(""),
  clientPhone: z.string().trim().max(40).default(""),
  clientAddress: z.string().trim().max(300).default(""),
  issueDate: z.string().datetime(),
  dueDate: z.string().datetime().nullable().default(null),
  currency: z.enum(CURRENCIES),
  items: z
    .array(
      z.object({
        description: z.string().trim().min(1, "Concepto vacío").max(300),
        quantity: z.number().positive().max(1_000_000),
        unitCents: z.number().int().min(0).max(10_000_000_000),
        /** Artículo del Catálogo de donde salió la línea (su foto va en el documento). */
        catalogItemId: z.string().max(64).nullish(),
      })
    )
    .min(1, "Agrega al menos un concepto")
    .max(100),
  /** Fotos del documento: ids devueltos por `POST /api/invoices/images` (hasta 4). */
  images: z.array(z.string().max(80)).max(MAX_INVOICE_IMAGES).default([]),
  discountCents: z.number().int().min(0).default(0),
  taxRateBp: z.number().int().min(0).max(10000),
  paymentMethod: z.string().trim().max(80).default(""),
  notes: z.string().max(1000).default(""),
  contactId: z.string().max(64).nullable().optional(),
  /** Miembro responsable; sin él, quien emite el documento. */
  responsibleUserId: z.string().max(64).nullable().optional(),
  /** Datos del pago (opcionales): fecha, referencia, abono, quién atendió. */
  paymentInfo: paymentInfoSchema.nullable().optional(),
});
