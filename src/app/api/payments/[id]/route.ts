import { apiError, withCapability } from "@/lib/api";
import { pagosDisabledResponse, pagosEnabled } from "@/server/payments/flag";
import { deletePaymentLink } from "@/server/payments/links";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

/** Elimina el registro de un cobro (si estaba pendiente, se desactiva en Stripe). */
export const DELETE = withCapability("payments", async (session, _req: Request, ctx: Params) => {
  if (!pagosEnabled()) return pagosDisabledResponse();
  const { id } = await ctx.params;
  const res = await deletePaymentLink(session.organizationId, id);
  if (res.ok) return Response.json({ deleted: true });
  if (res.error === "not_found") return apiError(404, "not_found", "Cobro no encontrado");
  if (res.error === "already_paid") {
    return apiError(409, "already_paid", "Un cobro ya pagado no se puede eliminar");
  }
  if (res.error === "cancel_first") {
    return apiError(409, "cancel_first", "Primero cancela el cobro; después ya lo puedes eliminar");
  }
  return apiError(502, "provider_error", res.detail ?? "El proveedor de pagos no pudo desactivar el link");
});
