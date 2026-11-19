import { z } from "zod";
import { apiError, parseBody, withSuperAdmin } from "@/lib/api";
import { isBusinessTypeId, isSelectableBusinessType } from "@/lib/business-types";
import { logAudit } from "@/server/audit/log";
import { enabledVerticals, getBusinessType, seedPrimaryAgentFromGiro, setBusinessType } from "@/server/business-type";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

const bodySchema = z.object({ businessType: z.string().min(1).nullable() });

/**
 * Fija el giro de un cliente (Administrador → Clientes). Es lo único que decide sus Utilidades del menú; el negocio
 * no lo cambia por su cuenta. Los formatos de cada utilidad se crean al abrirla. Si su agente principal está en blanco (cliente nuevo) se llena con la base del giro. null = genérico.
 */
export const PATCH = withSuperAdmin(async (admin, req: Request, ctx: Params) => {
  const { id } = await ctx.params;
  const body = await parseBody(req, bodySchema);
  if (!body.ok) return body.response;
  const next = body.data.businessType;
  if (next !== null && !isBusinessTypeId(next)) return apiError(422, "invalid_business_type", "Ese giro no existe");
  // Solo los 10 principales se asignan. Un negocio que ya tiene un giro anterior puede conservarlo (guardar sin cambiarlo) o
  // quitarlo (genérico), pero no se le asigna uno anterior a quien no lo tiene.
  if (next !== null && !isSelectableBusinessType(next, enabledVerticals()) && next !== (await getBusinessType(id))) {
    return apiError(422, "business_type_unavailable", "Ese giro ya no se ofrece: elige uno de los 10 principales");
  }
  await setBusinessType(id, next);
  // Cliente nuevo (agente aún en blanco): arranca con la base del giro. Si ya escribió algo, no se toca.
  const seeded = await seedPrimaryAgentFromGiro(id, next);
  await logAudit({
    organizationId: id,
    actor: { userId: admin.userId },
    action: "organization.business_type_changed",
    entityType: "organization",
    entityId: id,
    metadata: { businessType: next, by: "admin", agentSeeded: seeded },
  });
  return Response.json({ ok: true, businessType: next, agentSeeded: seeded });
});
