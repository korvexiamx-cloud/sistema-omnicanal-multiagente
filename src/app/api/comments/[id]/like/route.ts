import { z } from "zod";
import { apiError, parseBody, withCapability } from "@/lib/api";
import { commentsAvailable, commentsDisabledResponse } from "@/server/comments/access";
import { setCommentLiked } from "@/server/comments/like";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

const bodySchema = z.object({ liked: z.boolean() });

/** Da (o quita) el «me gusta» del negocio a un comentario de Facebook. */
export const POST = withCapability("messages", async (session, req: Request, ctx: Params) => {
  if (!(await commentsAvailable(session.organizationId))) return commentsDisabledResponse();
  const { id } = await ctx.params;
  const body = await parseBody(req, bodySchema);
  if (!body.ok) return body.response;

  const result = await setCommentLiked({
    organizationId: session.organizationId,
    commentId: id,
    liked: body.data.liked,
  });
  if (!result.ok) return apiError(result.status, "like_failed", result.message);
  return Response.json({ ok: true, liked: result.liked });
});
