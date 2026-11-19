import { z } from "zod";
import { apiError, parseBody, withSuperAdmin } from "@/lib/api";
import { setOrgSources } from "@/server/ai/source";
import { getDb, schema } from "@/lib/db";
import { eq } from "drizzle-orm";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

const source = z.enum(["pendiente", "own", "operator"]).nullable();
const bodySchema = z.object({ aiSource: source.optional(), voiceSource: source.optional() });

/**
 * Fija quién paga la IA y la voz de un cliente: `pendiente` (sin IA hasta que elija), `own` (su llave), `crm` (la de
 * el operador) o `null` (negocio de siempre: su llave si la hay, si no la de la instancia). Lo normal es que lo elija el
 * propio cliente; esto es para corregir o para cuentas que tú das de alta a mano.
 */
export const PATCH = withSuperAdmin(async (_admin, req: Request, ctx: Params) => {
  const { id } = await ctx.params;
  const body = await parseBody(req, bodySchema);
  if (!body.ok) return body.response;
  const [org] = await getDb().select({ id: schema.organization.id }).from(schema.organization).where(eq(schema.organization.id, id)).limit(1);
  if (!org) return apiError(404, "not_found", "No existe ese cliente");
  await setOrgSources(id, { aiSource: body.data.aiSource, voiceSource: body.data.voiceSource });
  return Response.json({ ok: true });
});
