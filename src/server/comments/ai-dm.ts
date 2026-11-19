import { z } from "zod";
import { chatJson } from "@/lib/ai";
import { AUTO_DM_MAX_LENGTH } from "@/lib/comments";
import { loadCommentAgentContext } from "@/server/comments/ai-context";
import type { schema } from "@/lib/db";

type CommentRow = typeof schema.comment.$inferSelect;

const outputSchema = z.object({ reply: z.string().min(1) });

/**
 * Redacta con el agente el MENSAJE PRIVADO que se le manda a quien comentó (modo «con IA»). Devuelve null si no se
 * pudo (agente apagado, proveedor caído, respuesta inválida): quien llama manda entonces el texto fijo del negocio, así
 * que un fallo de la IA nunca deja a la persona sin mensaje.
 */
export async function composeAiDm(
  c: CommentRow,
  opts: { instructions: string | null; firstName: string | null }
): Promise<string | null> {
  const loaded = await loadCommentAgentContext(c);
  if (!loaded.ok) {
    console.warn(`[comentarios] mensaje privado con IA no disponible (${c.id}): ${loaded.reason}`);
    return null;
  }
  const { profile, editorialBlock, kbText, postText } = loaded.ctx;
  const canal = c.channel === "facebook" ? "Facebook" : "Instagram";
  const system = [
    `Eres ${profile.name}, el agente de un negocio. Alguien comentó en ${canal} y le vas a escribir un MENSAJE PRIVADO (directo) para atenderlo.`,
    editorialBlock,
    postText &&
      `Contexto de la publicación donde comentó (para que tu mensaje sea relevante): "${postText.slice(0, 1500)}"`,
    kbText && `Base de conocimiento:\n${kbText}`,
    opts.instructions?.trim() &&
      `Instrucciones del negocio para responder comentarios (tono, cómo reaccionar, etc.):\n${opts.instructions.trim()}`,
    "Reglas: español, 2 a 4 frases, cálido y natural. " +
      (opts.firstName ? `Salúdalo por su nombre (${opts.firstName}). ` : "No sabes su nombre: no lo inventes. ") +
      "Responde a lo que comentó usando SOLO el conocimiento del negocio; si no sabes un dato (precio, disponibilidad), no lo inventes: pregunta qué necesita y di que lo ayudas por aquí. " +
      "Termina invitándolo a seguir la conversación en este chat. " +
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
    console.warn(`[comentarios] IA no pudo redactar el mensaje privado (${c.id}): ${res.detail}`);
    return null;
  }
  const text = res.data.reply.trim();
  return text ? text.slice(0, AUTO_DM_MAX_LENGTH) : null;
}
