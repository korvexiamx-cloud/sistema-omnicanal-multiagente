import { apiError, withAuth } from "@/lib/api";
import { can } from "@/server/roles/service";
import { readGalleryImage, removeGalleryImage } from "@/server/team/profile";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ userId: string; imageId: string }> };

/** Imagen de la galería (solo con sesión del mismo negocio). */
export const GET = withAuth(async (session, _req: Request, ctx: Params) => {
  const { userId, imageId } = await ctx.params;
  const bytes = await readGalleryImage(session.organizationId, userId, imageId);
  if (!bytes) return apiError(404, "not_found", "Imagen no encontrada");
  return new Response(new Uint8Array(bytes), {
    headers: { "content-type": "image/webp", "cache-control": "private, max-age=300" },
  });
});

export const DELETE = withAuth(async (session, _req: Request, ctx: Params) => {
  const { userId, imageId } = await ctx.params;
  if (session.userId !== userId && !(await can(session, "team"))) {
    return apiError(403, "forbidden", "Solo puedes editar tu propia galería.");
  }
  if (!(await removeGalleryImage(session.organizationId, userId, imageId))) {
    return apiError(404, "not_found", "Imagen no encontrada");
  }
  return Response.json({ deleted: true });
});
