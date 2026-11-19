import { publicacionesDisabledResponse, publicacionesEnabledFor } from "@/server/publications/flag";
import { apiError, withManager } from "@/lib/api";
import { deletePublication } from "@/server/publications/service";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

/** Quita el registro (no borra lo que ya salió en la red). */
export const DELETE = withManager(async (session, _req: Request, ctx: Params) => {
  if (!publicacionesEnabledFor(session.organizationId)) return publicacionesDisabledResponse();
  const { id } = await ctx.params;
  const ok = await deletePublication(session.organizationId, id);
  if (!ok) return apiError(409, "conflict", "No se encontró o todavía se está publicando");
  return Response.json({ ok: true });
});
