import { z } from "zod";
import { apiError, parseBody, withCapability } from "@/lib/api";
import { addComment } from "@/server/tickets/service";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

const bodySchema = z.object({ body: z.string().trim().min(1, "Escribe el comentario").max(4000) });

/** Comentario INTERNO (nunca llega al cliente). */
export const POST = withCapability("tickets", async (session, req: Request, ctx: Params) => {
  const { id } = await ctx.params;
  const body = await parseBody(req, bodySchema);
  if (!body.ok) return body.response;
  const comment = await addComment(session.organizationId, id, session.userId, body.data.body);
  if (!comment) return apiError(404, "not_found", "Ticket no encontrado");
  return Response.json({ comment }, { status: 201 });
});
