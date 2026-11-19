import { withAuth } from "@/lib/api";
import { commentsAvailable, commentsDisabledResponse } from "@/server/comments/access";
import { getPostPreview } from "@/server/comments/post-preview";

export const dynamic = "force-dynamic";

/** Vista previa de la publicación de un comentario (texto, imagen y enlace). */
export const GET = withAuth(async (session, req: Request) => {
  if (!(await commentsAvailable(session.organizationId))) return commentsDisabledResponse();
  const url = new URL(req.url);
  const channel = url.searchParams.get("channel");
  const postId = url.searchParams.get("postId");
  if ((channel !== "facebook" && channel !== "instagram") || !postId || postId.length > 200) {
    return Response.json({ error: { message: "Parámetros inválidos" } }, { status: 400 });
  }
  return Response.json({ preview: await getPostPreview(session.organizationId, channel, postId) });
});
