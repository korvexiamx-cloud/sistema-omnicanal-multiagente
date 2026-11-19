import { and, eq, gt, isNotNull } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { DEFAULT_AUTO_DM_TEXT } from "@/lib/comments";
import { MetaApiError } from "@/lib/meta/client";
import { getInstagramCredentialsByOrg } from "@/server/instagram/credentials";
import { getMessengerCredentialsByOrg } from "@/server/messenger/credentials";
import { getCommentSettings, toSettingsDto } from "@/server/comments/settings";
import { getPostRule } from "@/server/comments/post-rules";
import { resolvePostBehavior } from "@/lib/comment-post-rule";
import { firstNameFor, matchesKeywords, renderAutoDm } from "@/server/comments/auto-dm-text";
import { sendFacebookPrivateReply, sendInstagramPrivateReply } from "@/server/comments/private-reply";
import { FB_PREFIX, IG_PREFIX } from "@/server/inbox/identity";
import { recordAutoDmInInbox } from "@/server/comments/record-dm";
import { composeAiDm } from "@/server/comments/ai-dm";

type CommentRow = typeof schema.comment.$inferSelect;

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Manda el mensaje privado automático a quien acaba de comentar, si el negocio
 * lo tiene encendido y el comentario lo dispara. Nunca lanza: un fallo se guarda
 * en el comentario (`autoDmStatus = 'failed'`) y se ve en la sección Comentarios,
 * pero jamás tumba la recepción del webhook.
 */
export async function maybeSendAutoDm(c: CommentRow): Promise<void> {
  try {
    const settings = toSettingsDto(await getCommentSettings(c.organizationId));
    // Si esa publicación tiene su propia regla, manda sobre lo general (campo por campo).
    const behavior = resolvePostBehavior(settings, await getPostRule(c.organizationId, c.channel, c.postId));
    if (!behavior.dmEnabled) return;
    if (c.channel === "facebook" ? !settings.autoDmFacebook : !settings.autoDmInstagram) return;
    // Una respuesta dentro de un hilo no es un comentario nuevo de alguien nuevo.
    if (c.parentExternalId) return;
    // Con regla propia mandan SUS palabras (vacío = todo comentario de esa publicación); sin regla, las generales.
    if (!matchesKeywords(c.text, behavior.hasRule ? behavior.postKeywords : settings.autoDmKeywords)) return;

    const db = getDb();

    // Una persona que comenta cinco veces en la misma publicación recibe UN
    // mensaje, no cinco: se ve como spam y Meta lo penaliza.
    if (c.authorId && c.postId) {
      const previo = await db
        .select({ id: schema.comment.id })
        .from(schema.comment)
        .where(
          and(
            eq(schema.comment.organizationId, c.organizationId),
            eq(schema.comment.channel, c.channel),
            eq(schema.comment.authorId, c.authorId),
            eq(schema.comment.postId, c.postId),
            eq(schema.comment.autoDmStatus, "sent"),
            gt(schema.comment.autoDmAt, new Date(Date.now() - DAY_MS))
          )
        )
        .limit(1);
      if (previo.length > 0) {
        await mark(c.id, "skipped", null);
        return;
      }
    }

    // Un contacto bloqueado en el CRM no recibe mensajes automáticos, tampoco por un comentario.
    if (c.authorId) {
      const prefix = c.channel === "facebook" ? FB_PREFIX : IG_PREFIX;
      const [blocked] = await db
        .select({ id: schema.contact.id })
        .from(schema.contact)
        .where(
          and(
            eq(schema.contact.organizationId, c.organizationId),
            eq(schema.contact.waIdentity, `${prefix}${c.authorId}`),
            isNotNull(schema.contact.blockedAt)
          )
        )
        .limit(1);
      if (blocked) {
        await mark(c.id, "skipped", "Contacto bloqueado");
        return;
      }
    }

    const firstName = firstNameFor(c.channel, c.authorName);
    // Con IA: el agente redacta el mensaje a partir del comentario; si no se pudo, sale el texto fijo del negocio.
    const aiText =
      behavior.dmMode === "ia"
        ? await composeAiDm(c, { instructions: behavior.aiPrompt, firstName })
        : null;
    const text = aiText ?? renderAutoDm(behavior.dmText || DEFAULT_AUTO_DM_TEXT, firstName);

    let result;
    if (c.channel === "facebook") {
      const creds = await getMessengerCredentialsByOrg(c.organizationId);
      if (!creds || creds.source !== "meta") return void (await mark(c.id, "failed", "Facebook no está conectado por Meta"));
      result = await sendFacebookPrivateReply(creds, c.externalId, text);
    } else {
      const creds = await getInstagramCredentialsByOrg(c.organizationId);
      if (!creds || creds.source !== "meta") return void (await mark(c.id, "failed", "Instagram no está conectado por Meta"));
      result = await sendInstagramPrivateReply(creds, c.externalId, text);
    }

    await mark(c.id, "sent", null);
    await recordAutoDmInInbox({
      organizationId: c.organizationId,
      channel: c.channel,
      recipientId: result.recipientId,
      messageId: result.messageId,
      text,
      profileName: c.channel === "facebook" ? c.authorName : null,
    }).catch((err) => console.warn("[comentarios] no se pudo dejar el mensaje en la bandeja:", err));
  } catch (err) {
    const message = err instanceof MetaApiError ? err.message : "Error inesperado al mandar el mensaje privado";
    console.warn(`[comentarios] mensaje privado falló (${c.id}): ${message}`);
    await mark(c.id, "failed", message).catch(() => null);
  }
}

async function mark(id: string, status: "sent" | "failed" | "skipped", error: string | null): Promise<void> {
  await getDb()
    .update(schema.comment)
    .set({ autoDmStatus: status, autoDmError: error, autoDmAt: new Date() })
    .where(eq(schema.comment.id, id));
}
