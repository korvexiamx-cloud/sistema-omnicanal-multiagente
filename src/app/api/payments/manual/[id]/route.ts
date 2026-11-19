import { apiError, withCapability } from "@/lib/api";
import { pagosDisabledResponse, pagosEnabled } from "@/server/payments/flag";
import { deleteManualPayment } from "@/server/payments/manual";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

/** Borra un pago manual (p. ej. uno capturado por error). Los links de Stripe se cancelan por su propia ruta. */
export const DELETE = withCapability("payments", async (session, _req: Request, ctx: Params) => {
  if (!pagosEnabled()) return pagosDisabledResponse();
  const { id } = await ctx.params;
  if (!(await deleteManualPayment(session.organizationId, id))) {
    return apiError(404, "not_found", "Pago no encontrado");
  }
  return Response.json({ deleted: true });
});
