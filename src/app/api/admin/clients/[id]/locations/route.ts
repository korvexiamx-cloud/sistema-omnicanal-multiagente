import { z } from "zod";
import { apiError, parseBody, withSuperAdmin } from "@/lib/api";
import { logAudit } from "@/server/audit/log";
import { updateClientMaxLocations } from "@/server/admin/clients";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

// `null` = sin límite. Mínimo 1: un negocio con 0 ubicaciones no podría agendar nada.
const bodySchema = z.object({ maxLocations: z.number().int().min(1).max(500).nullable() });

/**
 * Cuántas ubicaciones puede dar de alta el cliente (Agenda → Ubicaciones). Sin ruta propia el tope solo viajaba
 * dentro del cobro; el administrador lo cambia aquí, solo. Si se baja por debajo de las que ya tiene, las conserva y
 * solo se le impide crear más.
 */
export const PATCH = withSuperAdmin(async (admin, req: Request, ctx: Params) => {
  const { id } = await ctx.params;
  const body = await parseBody(req, bodySchema);
  if (!body.ok) return body.response;
  const ok = await updateClientMaxLocations(id, body.data.maxLocations);
  if (!ok) return apiError(404, "not_found", "Cliente no encontrado");
  await logAudit({
    organizationId: id,
    actor: { userId: admin.userId },
    action: "location.limit_changed",
    entityType: "organization",
    entityId: id,
    metadata: { maxLocations: body.data.maxLocations },
  });
  return Response.json({ ok: true, maxLocations: body.data.maxLocations });
});
