import { apiError, withCapability } from "@/lib/api";
import { pagosDisabledResponse, pagosEnabled } from "@/server/payments/flag";
import { cancelPaymentLink } from "@/server/payments/links";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

/** Cancela un cobro pendiente: el link deja de funcionar en Stripe. */
export const POST = withCapability("payments", async (session, _req: Request, ctx: Params) => {
  if (!pagosEnabled()) return pagosDisabledResponse();
  const { id } = await ctx.params;
  const res = await cancelPaymentLink(session.organizationId, id);
  if (res.ok) return Response.json({ cancelled: true });
  if (res.error === "not_found") return apiError(404, "not_found", "Cobro no encontrado");
  if (res.error === "already_paid") {
    return apiError(409, "already_paid", "Un cobro ya pagado no se puede cancelar");
  }
  return apiError(502, "provider_error", res.detail ?? "El proveedor de pagos no pudo desactivar el link");
});
