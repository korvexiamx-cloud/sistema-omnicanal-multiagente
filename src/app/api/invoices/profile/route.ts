import { z } from "zod";
import { parseBody, withCapability, withPage } from "@/lib/api";
import { CURRENCIES } from "@/lib/money";
import { receiptOptionsSchema } from "@/lib/receipt-options";
import { getProfile, saveProfile } from "@/server/invoices/service";

export const dynamic = "force-dynamic";

/** Marca con la que la organización emite sus documentos. */
export const GET = withPage("invoicing", async (session) => {
  return Response.json({ profile: await getProfile(session.organizationId) });
});

// Logo ≤ 300 KB como data URL de imagen raster. SVG fuera a propósito: puede
// llevar scripts y el documento se imprime y se comparte.
const LOGO_RE = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/;

const schemaIn = z.object({
  businessName: z.string().trim().max(120),
  legalName: z.string().trim().max(160),
  taxId: z.string().trim().max(40),
  address: z.string().trim().max(300),
  phone: z.string().trim().max(40),
  email: z.string().trim().max(120),
  website: z.string().trim().max(120),
  logoDataUrl: z
    .string()
    .max(420_000)
    .regex(LOGO_RE, "El logo debe ser PNG, JPG o WebP")
    .nullable(),
  accentColor: z.string().regex(/^#[0-9a-fA-F]{6}$/, "Color inválido"),
  folioPrefix: z.string().trim().max(10),
  currency: z.enum(CURRENCIES),
  defaultTaxRateBp: z.number().int().min(0).max(10000),
  paymentInstructions: z.string().max(600),
  footerNote: z.string().max(600),
  autoReceiptOnPayment: z.boolean(),
  /** Opciones del resumen de pago (todo opcional). */
  receiptOptions: receiptOptionsSchema.optional(),
});

export const PUT = withCapability("invoices", async (session, req: Request) => {
  const body = await parseBody(req, schemaIn);
  if (!body.ok) return body.response;
  return Response.json({ profile: await saveProfile(session.organizationId, body.data) });
});
