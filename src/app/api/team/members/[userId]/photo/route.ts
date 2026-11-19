import { apiError, withAuth } from "@/lib/api";
import { can } from "@/server/roles/service";
import { MemberPhotoError, processMemberPhoto, setMemberPhoto } from "@/server/team/photos";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ userId: string }> };

/** Cada quien cambia su propia foto; propietario y administradores, la de cualquiera. */
async function allowed(session: { userId: string; role: string; organizationId: string }, userId: string) {
  return session.userId === userId || (await can(session, "team"));
}

/** Sube o cambia la foto. Cuerpo crudo (la imagen tal cual); el servidor valida y recorta a 256 px. */
export const POST = withAuth(async (session, req: Request, ctx: Params) => {
  const { userId } = await ctx.params;
  if (!(await allowed(session, userId))) return apiError(403, "forbidden", "Solo puedes cambiar tu propia foto.");
  try {
    const photoUrl = await processMemberPhoto(Buffer.from(await req.arrayBuffer()));
    if (!(await setMemberPhoto(session.organizationId, userId, photoUrl))) {
      return apiError(404, "not_found", "Miembro no encontrado");
    }
    return Response.json({ photoUrl });
  } catch (err) {
    if (err instanceof MemberPhotoError) return apiError(err.status, "invalid_image", err.message);
    throw err;
  }
});

export const DELETE = withAuth(async (session, _req: Request, ctx: Params) => {
  const { userId } = await ctx.params;
  if (!(await allowed(session, userId))) return apiError(403, "forbidden", "Solo puedes quitar tu propia foto.");
  if (!(await setMemberPhoto(session.organizationId, userId, null))) {
    return apiError(404, "not_found", "Miembro no encontrado");
  }
  return Response.json({ photoUrl: null });
});
