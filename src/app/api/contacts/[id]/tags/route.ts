import { z } from "zod";
import { apiError, parseBody, withAuth, withCapability } from "@/lib/api";
import { listContactTags, setContactTags } from "@/server/tags/service";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

export const GET = withAuth(async (session, _req: Request, ctx: Params) => {
  const { id } = await ctx.params;
  return Response.json({ tags: await listContactTags(session.organizationId, id) });
});

const putSchema = z.object({ tagIds: z.array(z.string().min(1)).max(50) });

/** Reemplaza las etiquetas del contacto por exactamente `tagIds`. */
export const PUT = withCapability("contacts_edit", async (session, req: Request, ctx: Params) => {
  const { id } = await ctx.params;
  const body = await parseBody(req, putSchema);
  if (!body.ok) return body.response;
  const tags = await setContactTags(session.organizationId, id, body.data.tagIds);
  if (!tags) return apiError(404, "not_found", "Contacto no encontrado");
  return Response.json({ tags });
});
