import { and, eq } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { graphRequest, MetaApiError } from "@/lib/meta/client";
import { getMessengerCredentialsByOrg, markMessengerReconnectRequired } from "@/server/messenger/credentials";
import { getInstagramCredentialsByOrg } from "@/server/instagram/credentials";
import { IG_GRAPH_BASE, IG_GRAPH_VERSION } from "@/server/instagram/send";

type ReplyResult = { ok: true } | { ok: false; status: number; message: string };

/**
 * Responde en público a un comentario, desde la cuenta del negocio.
 *
 * - Facebook: `POST /{comment-id}/comments` con el token de la página (permiso
 *   `pages_manage_engagement`).
 * - Instagram: `POST /{comment-id}/replies` en graph.instagram.com (permiso
 *   `instagram_business_manage_comments`).
 */
export async function replyToComment(input: {
  organizationId: string;
  commentId: string;
  text: string;
  userId: string;
}): Promise<ReplyResult> {
  const db = getDb();
  const rows = await db
    .select()
    .from(schema.comment)
    .where(scoped(schema.comment.organizationId, input.organizationId, eq(schema.comment.id, input.commentId)))
    .limit(1);
  const c = rows[0];
  if (!c) return { ok: false, status: 404, message: "Comentario no encontrado" };

  try {
    if (c.channel === "facebook") {
      const creds = await getMessengerCredentialsByOrg(input.organizationId);
      if (!creds || creds.source !== "meta") {
        return { ok: false, status: 409, message: "Conecta tu página de Facebook para responder comentarios" };
      }
      try {
        await graphRequest(`${c.externalId}/comments`, {
          method: "POST",
          token: creds.token,
          body: { message: input.text },
        });
      } catch (err) {
        if (err instanceof MetaApiError && err.isAuthError) {
          await markMessengerReconnectRequired(input.organizationId);
        }
        throw err;
      }
    } else {
      const creds = await getInstagramCredentialsByOrg(input.organizationId);
      if (!creds || creds.source !== "meta") {
        return { ok: false, status: 409, message: "Conecta tu cuenta de Instagram para responder comentarios" };
      }
      const res = await fetch(`${IG_GRAPH_BASE}/${IG_GRAPH_VERSION}/${c.externalId}/replies`, {
        method: "POST",
        headers: { Authorization: `Bearer ${creds.token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ message: input.text }),
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
        return { ok: false, status: 422, message: data?.error?.message ?? "Instagram no aceptó la respuesta" };
      }
    }
  } catch (err) {
    if (err instanceof MetaApiError) {
      return { ok: false, status: err.status === 0 || err.status >= 500 ? 503 : 422, message: err.message };
    }
    throw err;
  }

  await db
    .update(schema.comment)
    .set({
      status: "replied",
      replyText: input.text,
      repliedAt: new Date(),
      repliedByUserId: input.userId,
      aiReplyError: null,
    })
    .where(and(eq(schema.comment.id, c.id), eq(schema.comment.organizationId, input.organizationId)));
  return { ok: true };
}
