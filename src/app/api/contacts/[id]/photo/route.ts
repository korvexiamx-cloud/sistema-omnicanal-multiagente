import { apiError, withAuth } from "@/lib/api";
import { getContactById } from "@/server/contacts";
import { readPhoto } from "@/server/contacts/photo";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

/** Sirve la foto desde el volumen propio (con sesión y de la organización). La URL lleva `?v=` → caché larga. */
export const GET = withAuth(async (session, _req: Request, ctx: Params) => {
  const { id } = await ctx.params;
  const contact = await getContactById(session.organizationId, id);
  if (!contact?.photoPath) return apiError(404, "not_found", "Sin foto");
  const data = await readPhoto(session.organizationId, id);
  if (!data) return apiError(404, "not_found", "Sin foto");
  return new Response(new Uint8Array(data), {
    headers: {
      "content-type": "image/webp",
      "cache-control": "private, max-age=31536000, immutable",
      "x-content-type-options": "nosniff",
    },
  });
});
