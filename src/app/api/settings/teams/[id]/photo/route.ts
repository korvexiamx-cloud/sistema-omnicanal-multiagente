import { eq } from "drizzle-orm";
import { apiError, withCapability } from "@/lib/api";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { MemberPhotoError, processMemberPhoto } from "@/server/team/photos";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

async function setPhoto(organizationId: string, id: string, photoUrl: string | null) {
  const rows = await getDb()
    .update(schema.team)
    .set({ photoUrl })
    .where(scoped(schema.team.organizationId, organizationId, eq(schema.team.id, id), eq(schema.team.kind, "group")))
    .returning({ id: schema.team.id });
  return rows.length > 0;
}

/** Sube o cambia la foto del equipo (cuerpo crudo; el servidor valida y recorta a 256 px, igual que la de un miembro). */
export const POST = withCapability("team", async (session, req: Request, ctx: Params) => {
  const { id } = await ctx.params;
  try {
    const photoUrl = await processMemberPhoto(Buffer.from(await req.arrayBuffer()));
    if (!(await setPhoto(session.organizationId, id, photoUrl))) return apiError(404, "not_found", "Equipo no encontrado");
    return Response.json({ photoUrl });
  } catch (err) {
    if (err instanceof MemberPhotoError) return apiError(err.status, "invalid_image", err.message);
    throw err;
  }
});

export const DELETE = withCapability("team", async (session, _req: Request, ctx: Params) => {
  const { id } = await ctx.params;
  if (!(await setPhoto(session.organizationId, id, null))) return apiError(404, "not_found", "Equipo no encontrado");
  return Response.json({ photoUrl: null });
});
