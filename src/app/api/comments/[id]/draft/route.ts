import { z } from "zod";
import { and, eq } from "drizzle-orm";
import { apiError, parseBody, withCapability } from "@/lib/api";
import { getDb, schema } from "@/lib/db";
import { commentsAvailable, commentsDisabledResponse } from "@/server/comments/access";
import { draftPublicReply } from "@/server/comments/ai-draft";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

const bodySchema = z.object({ instructions: z.string().trim().max(500).optional() });

/** Redacta con el agente un borrador de respuesta pública a ESTE comentario (no publica nada). */
export const POST = withCapability("messages", async (session, req: Request, ctx: Params) => {
  if (!(await commentsAvailable(session.organizationId))) return commentsDisabledResponse();
  const { id } = await ctx.params;
  const body = await parseBody(req, bodySchema);
  if (!body.ok) return body.response;

  const rows = await getDb()
    .select()
    .from(schema.comment)
    .where(and(eq(schema.comment.id, id), eq(schema.comment.organizationId, session.organizationId)))
    .limit(1);
  const comment = rows[0];
  if (!comment) return apiError(404, "not_found", "Comentario no encontrado");

  const draft = await draftPublicReply(comment, body.data.instructions ?? null);
  if (!draft.ok) return apiError(422, "draft_failed", draft.message);
  return Response.json({ text: draft.text });
});
