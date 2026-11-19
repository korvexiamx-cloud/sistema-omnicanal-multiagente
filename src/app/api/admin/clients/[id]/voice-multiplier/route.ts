import { z } from "zod";
import { parseBody, withSuperAdmin } from "@/lib/api";
import { updateClientVoiceCostMultiplier } from "@/server/admin/clients";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

// Nunca menor a 1: 1 = al costo. El tope evita un tecleo accidental (ej. 100 por 1.0).
const bodySchema = z.object({ multiplier: z.number().min(1).max(50) });

/** Fija el multiplicador de la voz (Fish Audio) de este cliente: su ganancia cuando la key es del operador. */
export const PATCH = withSuperAdmin(async (_admin, req: Request, ctx: Params) => {
  const { id } = await ctx.params;
  const body = await parseBody(req, bodySchema);
  if (!body.ok) return body.response;
  await updateClientVoiceCostMultiplier(id, body.data.multiplier);
  return Response.json({ ok: true });
});
