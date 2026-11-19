import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { getDb, schema } from "@/lib/db";
import { chatJson } from "@/lib/ai";
import { COMMENT_REPLY_MAX, DEFAULT_PUBLIC_REPLY_TEXT } from "@/lib/comments";
import { getCommentSettings, toSettingsDto } from "@/server/comments/settings";
import { getPostRule } from "@/server/comments/post-rules";
import { resolvePostBehavior } from "@/lib/comment-post-rule";
import { firstNameFor, matchesKeywords, renderAutoDm } from "@/server/comments/auto-dm-text";
import { replyToComment } from "@/server/comments/reply";
import { fixedCommentReply } from "@/server/comments/fixed-reply";
import { loadCommentAgentContext } from "@/server/comments/ai-context";

type CommentRow = typeof schema.comment.$inferSelect;

const outputSchema = z.object({ reply: z.string().min(1) });

/**
 * Responde en público un comentario nuevo, si el negocio lo encendió: con el TEXTO FIJO que escribió (modo «fijo») o
 * redactado por el agente de IA (modo «ia»). Nunca lanza: un fallo se registra y el comentario queda «Nuevo» para
 * responderlo a mano.
 */
export async function maybeSendAiReply(c: CommentRow): Promise<void> {
  try {
    const settings = toSettingsDto(await getCommentSettings(c.organizationId));
    // Si esa publicación tiene su propia regla, manda sobre lo general (campo por campo).
    const rule = await getPostRule(c.organizationId, c.channel, c.postId);
    const behavior = resolvePostBehavior(settings, rule);
    const mode = behavior.publicMode;
    if (mode === "off") return;
    if (c.channel === "facebook" ? !settings.autoDmFacebook : !settings.autoDmInstagram) return;
    // Solo comentarios nuevos de la publicación, no respuestas dentro de un hilo.
    if (c.parentExternalId) return;
    // Con regla propia mandan SUS palabras (vacío = todo comentario de esa publicación); sin regla, las generales.
    if (!matchesKeywords(c.text, behavior.hasRule ? behavior.postKeywords : settings.autoDmKeywords)) return;

    // Texto fijo del negocio: sin modelo, sin depender de que el agente esté encendido.
    if (mode === "fijo") {
      const text = renderAutoDm(
        behavior.publicText || DEFAULT_PUBLIC_REPLY_TEXT,
        firstNameFor(c.channel, c.authorName)
      );
      const sent = await replyToComment({
        organizationId: c.organizationId,
        commentId: c.id,
        text: text.slice(0, COMMENT_REPLY_MAX),
        userId: "ai-agent",
      });
      if (!sent.ok) {
        console.warn(`[comentarios] respuesta pública fija falló (${c.id}): ${sent.message}`);
        await fail(c, sent.message);
      }
      return;
    }

    const loaded = await loadCommentAgentContext(c);
    if (!loaded.ok) return fail(c, loaded.reason);
    const { profile, editorialBlock, kbText, postText } = loaded.ctx;

    // Casos claros (piden precio/informes, o solo agradecen): plantilla del CÓDIGO, sin modelo. Una queja nunca.
    // Con indicación propia para esta publicación, la IA redacta siempre (la plantilla de código no la conoce).
    const fixed = rule?.aiReplyPrompt ? null : fixedCommentReply(c.text, { useEmojis: profile.useEmojis });
    if (fixed) {
      const sent = await replyToComment({
        organizationId: c.organizationId,
        commentId: c.id,
        text: fixed.slice(0, COMMENT_REPLY_MAX),
        userId: "ai-agent",
      });
      if (!sent.ok) {
        console.warn(`[comentarios] respuesta pública fija falló (${c.id}): ${sent.message}`);
        await fail(c, sent.message);
      }
      return;
    }

    const system = [
      `Eres ${profile.name}, el agente de un negocio. Respondes EN PÚBLICO un comentario de ${
        c.channel === "facebook" ? "Facebook" : "Instagram"
      }.`,
      editorialBlock,
      postText &&
        `Contexto de la publicación donde se dejó el comentario (úsalo para que tu respuesta sea relevante a lo que se publicó): "${postText.slice(0, 1500)}"`,
      kbText && `Base de conocimiento:\n${kbText}`,
      behavior.aiPrompt &&
        `Instrucciones para responder comentarios (tono, cómo reaccionar a memes, bromas, groserías, etc.):\n${behavior.aiPrompt}`,
      "Reglas: responde en español, máximo 2 frases, amable y natural. Por ser público, NO des precios exactos, teléfonos, datos personales ni promesas; invita a continuar por mensaje privado (\"te escribimos por privado\") solo cuando el comentario realmente lo requiera (pregunta de compra/precio/disponibilidad). " +
        (profile.useEmojis ? "Puedes usar un emoji." : "No uses emojis.") +
        ' Responde SOLO JSON: {"reply":"..."}.',
    ]
      .filter(Boolean)
      .join("\n\n");

    const res = await chatJson(
      outputSchema,
      [
        { role: "system", content: system },
        { role: "user", content: `Comentario de ${c.authorName ?? "un cliente"}: ${c.text}` },
      ],
      { organizationId: c.organizationId, timeoutMs: 30_000 }
    );
    if (!res.ok) {
      console.warn(`[comentarios] IA no pudo redactar la respuesta (${c.id}): ${res.detail}`);
      return fail(c, `La IA no pudo redactar: ${res.detail}`.slice(0, 300));
    }

    const out = await replyToComment({
      organizationId: c.organizationId,
      commentId: c.id,
      text: res.data.reply.trim().slice(0, COMMENT_REPLY_MAX),
      userId: "ai-agent",
    });
    if (!out.ok) {
      console.warn(`[comentarios] respuesta pública con IA falló (${c.id}): ${out.message}`);
      await fail(c, out.message);
    }
  } catch (err) {
    console.warn(`[comentarios] respuesta pública con IA falló (${c.id}):`, err);
    await fail(c, err instanceof Error ? err.message : "Error inesperado").catch(() => null);
  }
}

async function fail(c: CommentRow, message: string): Promise<void> {
  await getDb()
    .update(schema.comment)
    .set({ aiReplyError: message })
    .where(and(eq(schema.comment.id, c.id), eq(schema.comment.organizationId, c.organizationId)));
}
