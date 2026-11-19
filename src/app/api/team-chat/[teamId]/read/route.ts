import { apiError, withAuth } from "@/lib/api";
import { isTeamMember, markRead } from "@/server/team-chat/service";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ teamId: string }> };

/** Marca el chat del equipo como leído hasta este momento. */
export const POST = withAuth(async (session, _req: Request, ctx: Ctx) => {
  const { teamId } = await ctx.params;
  if (!(await isTeamMember(session.organizationId, session.userId, teamId))) {
    return apiError(404, "not_found", "Equipo no encontrado");
  }
  await markRead(teamId, session.userId);
  return Response.json({ ok: true });
});
