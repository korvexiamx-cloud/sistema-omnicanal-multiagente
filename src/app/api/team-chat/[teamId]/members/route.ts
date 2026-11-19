import { apiError, withAuth } from "@/lib/api";
import { isTeamMember, listTeamMembers } from "@/server/team-chat/service";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ teamId: string }> };

/** Los miembros del equipo (foto, rol y si están en línea): menú de @ y panel «Usuarios del sistema». Solo los ve quien es miembro. */
export const GET = withAuth(async (session, _req: Request, ctx: Ctx) => {
  const { teamId } = await ctx.params;
  if (!(await isTeamMember(session.organizationId, session.userId, teamId))) {
    return apiError(404, "not_found", "Equipo no encontrado");
  }
  return Response.json({ members: await listTeamMembers(teamId, session.organizationId) });
});
