import { z } from "zod";
import { apiError, parseBody, withCapability } from "@/lib/api";
import { MANUAL_PAYMENT_METHODS } from "@/lib/payments-summary";
import { pagosDisabledResponse, pagosEnabled } from "@/server/payments/flag";
import { createManualPayment } from "@/server/payments/manual";

export const dynamic = "force-dynamic";

const postSchema = z
  .object({
    contactId: z.string().min(1),
    /** Centavos enteros, mayor a cero. */
    amountCents: z.number().int().min(1).max(1_000_000_000_00),
    method: z.enum(MANUAL_PAYMENT_METHODS),
    /** Cuándo se cobró (ISO); sin fecha, ahora. */
    paidAt: z.string().datetime({ offset: true }).optional(),
    note: z.string().trim().max(500).nullish(),
    /** Servicio del historial del contacto al que corresponde. */
    leadItemId: z.string().min(1).nullish(),
  })
  .strict();

/** Registra un pago manual (efectivo, transferencia, terminal…). Mismo permiso que crear links de cobro. */
export const POST = withCapability("payments", async (session, req: Request) => {
  if (!pagosEnabled()) return pagosDisabledResponse();
  const body = await parseBody(req, postSchema);
  if (!body.ok) return body.response;

  const res = await createManualPayment({
    organizationId: session.organizationId,
    userId: session.userId,
    contactId: body.data.contactId,
    amountCents: body.data.amountCents,
    method: body.data.method,
    paidAt: body.data.paidAt ? new Date(body.data.paidAt) : undefined,
    note: body.data.note ?? null,
    leadItemId: body.data.leadItemId ?? null,
  });
  if (res.ok) return Response.json({ id: res.id }, { status: 201 });
  if (res.error === "contact_not_found") return apiError(404, "contact_not_found", "Contacto no encontrado");
  if (res.error === "item_not_found") {
    return apiError(422, "item_not_found", "Ese servicio no es de este contacto");
  }
  return apiError(422, "future_date", "La fecha del pago no puede ser futura");
});
