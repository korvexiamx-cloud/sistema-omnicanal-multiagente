import { apiError, withAuth } from "@/lib/api";
import { isManager } from "@/lib/roles";
import { getMemberHistory, isOrgMember } from "@/server/team/member-history";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ userId: string }> };

const DAY_MS = 86_400_000;

/**
 * Historial de un miembro (cotizaciones, ventas, servicios realizados). Cada quien ve el SUYO; propietario y
 * administradores ven el de cualquiera. `?days=` (1–730, por defecto 90).
 */
export const GET = withAuth(async (session, req: Request, ctx: Params) => {
  const { userId } = await ctx.params;
  if (userId !== session.userId && !isManager(session.role)) {
    return apiError(403, "forbidden", "Solo puedes ver tu propio historial");
  }
  if (!(await isOrgMember(session.organizationId, userId))) {
    return apiError(404, "not_found", "Miembro no encontrado");
  }
  const raw = Number(new URL(req.url).searchParams.get("days") ?? "90");
  const days = Number.isFinite(raw) ? Math.min(730, Math.max(1, Math.round(raw))) : 90;
  const to = new Date(Date.now() + DAY_MS); // incluye lo de hoy
  const from = new Date(to.getTime() - (days + 1) * DAY_MS);
  return Response.json({ days, history: await getMemberHistory(session.organizationId, userId, { from, to }) });
});
