import { z } from "zod";
import { and, eq } from "drizzle-orm";
import { apiError, parseBody, withCapability } from "@/lib/api";
import { getDb, schema } from "@/lib/db";
import { commentsAvailable, commentsDisabledResponse } from "@/server/comments/access";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

// Solo se puede marcar como atendido o volver a dejarlo pendiente; "respondido"
// lo pone el envío de una respuesta.
const patchSchema = z.object({ status: z.enum(["new", "done"]) });

export const PATCH = withCapability("messages", async (session, req: Request, ctx: Params) => {
  if (!(await commentsAvailable(session.organizationId))) return commentsDisabledResponse();
  const { id } = await ctx.params;
  const body = await parseBody(req, patchSchema);
  if (!body.ok) return body.response;

  const updated = await getDb()
    .update(schema.comment)
    .set({ status: body.data.status })
    .where(and(eq(schema.comment.id, id), eq(schema.comment.organizationId, session.organizationId)))
    .returning({ id: schema.comment.id });
  if (!updated[0]) return apiError(404, "not_found", "Comentario no encontrado");
  return Response.json({ ok: true });
});

/** Borra un comentario del registro (ej. quedó huérfano tras desconectar el canal). */
export const DELETE = withCapability("messages", async (session, _req: Request, ctx: Params) => {
  if (!(await commentsAvailable(session.organizationId))) return commentsDisabledResponse();
  const { id } = await ctx.params;

  const deleted = await getDb()
    .delete(schema.comment)
    .where(and(eq(schema.comment.id, id), eq(schema.comment.organizationId, session.organizationId)))
    .returning({ id: schema.comment.id });
  if (!deleted[0]) return apiError(404, "not_found", "Comentario no encontrado");
  return Response.json({ ok: true });
});
