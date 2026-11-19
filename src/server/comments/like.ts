import { and, eq } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { graphRequest, MetaApiError } from "@/lib/meta/client";
import { shouldLikeComment } from "@/lib/reactions";
import { getCommentSettings } from "@/server/comments/settings";
import { getMessengerCredentialsByOrg, markMessengerReconnectRequired } from "@/server/messenger/credentials";

type CommentRow = typeof schema.comment.$inferSelect;
type LikeResult = { ok: true; liked: boolean } | { ok: false; status: number; message: string };

/**
 * «Me gusta» (o quitarlo) del negocio a un comentario de FACEBOOK, con el token de la página
 * (`POST|DELETE /{comment-id}/likes`, permiso `pages_manage_engagement`). Instagram no permite dar «me gusta» a
 * comentarios por API: ahí se responde con un 422 claro en vez de fingir que funcionó.
 */
export async function setCommentLiked(input: {
  organizationId: string;
  commentId: string;
  liked: boolean;
}): Promise<LikeResult> {
  const db = getDb();
  const rows = await db
    .select()
    .from(schema.comment)
    .where(scoped(schema.comment.organizationId, input.organizationId, eq(schema.comment.id, input.commentId)))
    .limit(1);
  const c = rows[0];
  if (!c) return { ok: false, status: 404, message: "Comentario no encontrado" };
  if (c.channel !== "facebook") {
    return { ok: false, status: 422, message: "Instagram no permite dar «me gusta» a comentarios desde aquí" };
  }

  const creds = await getMessengerCredentialsByOrg(input.organizationId);
  if (!creds || creds.source !== "meta") {
    return { ok: false, status: 409, message: "Conecta tu página de Facebook para dar «me gusta»" };
  }
  try {
    await graphRequest(`${c.externalId}/likes`, { method: input.liked ? "POST" : "DELETE", token: creds.token });
  } catch (err) {
    if (err instanceof MetaApiError) {
      if (err.isAuthError) await markMessengerReconnectRequired(input.organizationId);
      return { ok: false, status: err.status === 0 || err.status >= 500 ? 503 : 422, message: err.message };
    }
    throw err;
  }

  await db
    .update(schema.comment)
    .set({ liked: input.liked })
    .where(and(eq(schema.comment.id, c.id), eq(schema.comment.organizationId, input.organizationId)));
  return { ok: true, liked: input.liked };
}

/**
 * «Me gusta» automático a un comentario nuevo de Facebook según el modo del negocio. Solo comentarios nuevos de la
 * publicación (no respuestas dentro de un hilo) y nunca a uno que el propio negocio escribió. Best-effort: nunca
 * lanza ni frena la recepción del webhook.
 */
export async function maybeAutoLike(c: CommentRow): Promise<void> {
  try {
    if (c.channel !== "facebook" || c.parentExternalId) return;
    const settings = await getCommentSettings(c.organizationId);
    if (!settings || !shouldLikeComment(c.text, settings.reactionCommentMode)) return;
    const res = await setCommentLiked({ organizationId: c.organizationId, commentId: c.id, liked: true });
    if (!res.ok) console.warn(`[comentarios] «me gusta» automático falló (${c.id}): ${res.message}`);
  } catch (err) {
    console.warn(`[comentarios] «me gusta» automático falló (${c.id}):`, err instanceof Error ? err.message : err);
  }
}
