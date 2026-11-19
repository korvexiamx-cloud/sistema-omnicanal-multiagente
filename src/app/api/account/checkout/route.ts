import { z } from "zod";
import { apiError, parseBody, withManager } from "@/lib/api";
import { createPaymentLink } from "@/server/admin/payment-portal";

export const dynamic = "force-dynamic";

const bodySchema = z.object({ planId: z.string().trim().min(1).max(100) });

/** Genera el link de pago del plan elegido para la organización de quien lo pide. */
export const POST = withManager(async (session, req: Request) => {
  const body = await parseBody(req, bodySchema);
  if (!body.ok) return body.response;
  const r = await createPaymentLink(session.organizationId, body.data.planId);
  if (!r.ok) return apiError(422, "payment_unavailable", r.message);
  return Response.json({ url: r.url });
}, { allowLocked: true });
