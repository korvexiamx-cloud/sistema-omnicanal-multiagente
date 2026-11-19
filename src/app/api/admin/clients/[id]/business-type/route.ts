import { z } from "zod";
import { apiError, parseBody, withSuperAdmin } from "@/lib/api";
import { setClientBusinessTypeOp } from "@/server/admin/ops";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

const bodySchema = z.object({ businessType: z.string().min(1).nullable() });

/**
 * Fija (o quita) el giro de un cliente: decide sus Utilidades y, si su agente principal está en blanco, lo llena con la
 * base del giro. El cliente no puede cambiarlo.
 */
export const PATCH = withSuperAdmin(async (admin, req: Request, ctx: Params) => {
  const { id } = await ctx.params;
  const body = await parseBody(req, bodySchema);
  if (!body.ok) return body.response;
  const r = await setClientBusinessTypeOp(admin, id, body.data.businessType);
  if (!r.ok) return apiError(422, r.code, r.message);
  return Response.json({ ok: true, businessType: body.data.businessType, agentSeeded: r.agentSeeded });
});
