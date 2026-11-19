import { z } from "zod";
import { apiError, parseBody, withCapability } from "@/lib/api";
import { COMMENT_REPLY_MAX } from "@/lib/comments";
import { commentsAvailable, commentsDisabledResponse } from "@/server/comments/access";
import { replyToComment } from "@/server/comments/reply";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

const bodySchema = z.object({ text: z.string().trim().min(1).max(COMMENT_REPLY_MAX) });

/** Responde en público al comentario, desde la cuenta del negocio. */
export const POST = withCapability("messages", async (session, req: Request, ctx: Params) => {
  if (!(await commentsAvailable(session.organizationId))) return commentsDisabledResponse();
  const { id } = await ctx.params;
  const body = await parseBody(req, bodySchema);
  if (!body.ok) return body.response;

  const result = await replyToComment({
    organizationId: session.organizationId,
    commentId: id,
    text: body.data.text,
    userId: session.userId,
  });
  if (!result.ok) return apiError(result.status, "reply_failed", result.message);
  return Response.json({ ok: true });
});
