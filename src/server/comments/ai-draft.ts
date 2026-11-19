import { z } from "zod";
import { chatJson } from "@/lib/ai";
import { COMMENT_REPLY_MAX } from "@/lib/comments";
import { loadCommentAgentContext } from "@/server/comments/ai-context";
import type { schema } from "@/lib/db";

type CommentRow = typeof schema.comment.$inferSelect;

const outputSchema = z.object({ reply: z.string().min(1) });

/**
 * Borrador de la respuesta PÚBLICA a UN comentario concreto, a pedido de una persona: el agente redacta siguiendo la
 * indicación que ella escribió para ese comentario («dile que el viernes sí abrimos», «agradece y pásale el link»). No
 * publica nada: devuelve el texto para que lo revise, lo edite y lo publique ella.
 */
export async function draftPublicReply(
  c: CommentRow,
  instructions: string | null
): Promise<{ ok: true; text: string } | { ok: false; message: string }> {
  const loaded = await loadCommentAgentContext(c);
  if (!loaded.ok) return { ok: false, message: loaded.reason };
  const { profile, editorialBlock, kbText, postText } = loaded.ctx;
  const canal = c.channel === "facebook" ? "Facebook" : "Instagram";
  const system = [
    `Eres ${profile.name}, el agente de un negocio. Vas a redactar la respuesta EN PÚBLICO a un comentario de ${canal}.`,
    editorialBlock,
    postText &&
      `Contexto de la publicación donde se dejó el comentario (para que sea relevante): "${postText.slice(0, 1500)}"`,
    kbText && `Base de conocimiento:\n${kbText}`,
    instructions?.trim() &&
      `Indicación de la persona del negocio para ESTA respuesta (tiene prioridad sobre tu estilo habitual; síguela sin inventar datos que no te dé ni estén en el conocimiento):\n${instructions.trim()}`,
    "Reglas: español, máximo 2 frases, amable y natural. Por ser público, NO des teléfonos ni datos personales. " +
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
  if (!res.ok) return { ok: false, message: `La IA no pudo redactar: ${res.detail}`.slice(0, 300) };
  const text = res.data.reply.trim().slice(0, COMMENT_REPLY_MAX);
  return text ? { ok: true, text } : { ok: false, message: "La IA devolvió una respuesta vacía" };
}
