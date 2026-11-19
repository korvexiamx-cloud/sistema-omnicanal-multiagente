import { apiError, parseBody, withAuth } from "@/lib/api";
import { profilePatchSchema } from "@/lib/pro-profile";
import { can } from "@/server/roles/service";
import { updateProfile } from "@/server/team/profile";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ userId: string }> };

/** Cada miembro edita su propio perfil; propietario/admin, el de todos. */
export const PATCH = withAuth(async (session, req: Request, ctx: Params) => {
  const { userId } = await ctx.params;
  if (session.userId !== userId && !(await can(session, "team"))) {
    return apiError(403, "forbidden", "Solo puedes editar tu propio perfil.");
  }
  const body = await parseBody(req, profilePatchSchema);
  if (!body.ok) return body.response;
  const profile = await updateProfile(session.organizationId, userId, body.data);
  if (!profile) return apiError(404, "not_found", "Miembro no encontrado");
  return Response.json({ profile });
});
