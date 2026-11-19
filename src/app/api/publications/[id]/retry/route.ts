import { publicacionesDisabledResponse, publicacionesEnabledFor } from "@/server/publications/flag";
import { apiError, withManager } from "@/lib/api";
import { retryPublication } from "@/server/publications/service";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

/** Reintenta solo los destinos que fallaron. */
export const POST = withManager(async (session, _req: Request, ctx: Params) => {
  if (!publicacionesEnabledFor(session.organizationId)) return publicacionesDisabledResponse();
  const { id } = await ctx.params;
  const ok = await retryPublication(session.organizationId, id);
  if (!ok) return apiError(409, "conflict", "Solo se reintentan publicaciones con errores");
  return Response.json({ ok: true }, { status: 202 });
});
