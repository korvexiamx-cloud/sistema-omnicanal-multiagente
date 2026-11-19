import { apiError, withAuth } from "@/lib/api";
import { can } from "@/server/roles/service";
import { addGalleryImage, ProfileError } from "@/server/team/profile";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ userId: string }> };

/** Sube una imagen a la galería (cuerpo crudo). El servidor valida tipo y peso y la reduce. */
export const POST = withAuth(async (session, req: Request, ctx: Params) => {
  const { userId } = await ctx.params;
  if (session.userId !== userId && !(await can(session, "team"))) {
    return apiError(403, "forbidden", "Solo puedes editar tu propia galería.");
  }
  try {
    const image = await addGalleryImage(session.organizationId, userId, Buffer.from(await req.arrayBuffer()));
    return Response.json({ image: { id: image.id } });
  } catch (err) {
    if (err instanceof ProfileError) return apiError(err.status, "invalid_image", err.message);
    throw err;
  }
});
