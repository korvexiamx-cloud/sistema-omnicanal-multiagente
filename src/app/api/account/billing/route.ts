import { apiError, withManager } from "@/lib/api";
import { getOrganizationBillingStatus } from "@/server/admin/clients";

export const dynamic = "force-dynamic";

/** Estado del servicio del propio negocio: plan, pagos y topes (solo lectura). */
export const GET = withManager(async (session) => {
  const status = await getOrganizationBillingStatus(session.organizationId);
  if (!status) return apiError(404, "not_found", "Organización no encontrada");
  return Response.json({ status });
}, { allowLocked: true });
