import { getDb, schema } from "@/lib/db";
import { maybeSendAutoDm } from "@/server/comments/auto-dm";
import { maybeSendAiReply } from "@/server/comments/ai-reply";
import { maybeAutoLike } from "@/server/comments/like";
import { newId } from "@/lib/db/ids";
import { isChannelEnabledForOrg } from "@/server/channels/enabled";
import { getInstagramCredentialsByIgUserId } from "@/server/instagram/credentials";
import { getMessengerCredentialsByPageId } from "@/server/messenger/credentials";
import { publish } from "@/server/events/bus";
import { parseMetaComments } from "@/server/comments/parse";

/**
 * Guarda los comentarios que llegan por el webhook de Meta (Facebook e
 * Instagram). Se llama desde los mismos webhooks de mensajes: la fuente y la
 * firma ya se validaron ahí.
 */
export async function processMetaComments(payload: unknown): Promise<void> {
  const events = parseMetaComments(payload);
  for (const evt of events) {
    const creds =
      evt.channel === "facebook"
        ? await getMessengerCredentialsByPageId(evt.routeKey)
        : await getInstagramCredentialsByIgUserId(evt.routeKey);
    if (!creds) {
      console.warn(`[comentarios] evento para una cuenta desconocida (${evt.routeKey})`);
      continue;
    }
    // Los comentarios pertenecen al canal de mensajes de la misma cuenta.
    const channel = evt.channel === "facebook" ? "messenger" : "instagram";
    if (!(await isChannelEnabledForOrg(creds.organizationId, channel))) continue;
    if (creds.source !== "meta") continue;

    // Lo que comenta el propio negocio (respuestas suyas) no es una pregunta
    // pendiente: no se lista como comentario nuevo.
    if (evt.authorId && evt.authorId === evt.routeKey) continue;

    const db = getDb();
    const inserted = await db
      .insert(schema.comment)
      .values({
        id: newId("comment"),
        organizationId: creds.organizationId,
        channel: evt.channel,
        externalId: evt.externalId,
        postId: evt.postId,
        parentExternalId: evt.parentExternalId,
        authorId: evt.authorId,
        authorName: evt.authorName,
        text: evt.text,
        commentedAt: evt.commentedAt,
      })
      // Meta reintenta: el mismo comentario dos veces no se duplica.
      .onConflictDoNothing()
      .returning();

    const row = inserted[0];
    if (row) {
      publish(creds.organizationId, { type: "comment.new", data: { commentId: row.id } });
      // Mensaje privado automático (si el negocio lo encendió). No bloquea ni tumba la recepción.
      await maybeSendAutoDm(row);
      // Respuesta pública redactada por el agente (si el negocio la encendió).
      await maybeSendAiReply(row);
      // «Me gusta» automático (si el negocio lo encendió).
      await maybeAutoLike(row);
    }
  }
}
