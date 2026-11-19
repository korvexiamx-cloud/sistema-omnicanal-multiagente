import { asc, eq } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { getPostPreview } from "@/server/comments/post-preview";

import { getAgent } from "@/server/agents/resolve";
type CommentRow = typeof schema.comment.$inferSelect;
type ProfileRow = typeof schema.agentProfile.$inferSelect;

/**
 * Lo que el agente sabe al contestar un comentario (en público o por privado): quién es, su tono, el conocimiento del
 * negocio y de qué trataba la publicación. Compartido por `ai-reply.ts` (respuesta pública) y `ai-dm.ts` (mensaje
 * privado) para que las dos voces sean la misma.
 */
type CommentAgentContext = {
  profile: ProfileRow;
  /** Persona, tono, datos y reglas del negocio (o el «prompt completo» si lo armó así). */
  editorialBlock: string;
  kbText: string;
  postText: string | null;
};

type CommentAgentContextResult = { ok: true; ctx: CommentAgentContext } | { ok: false; reason: string };

export async function loadCommentAgentContext(c: CommentRow): Promise<CommentAgentContextResult> {
  const db = getDb();
  const profile = await getAgent(c.organizationId, { channel: c.channel });
  if (!profile) return { ok: false, reason: "No hay perfil de agente configurado" };
  if (!profile.enabled) return { ok: false, reason: "El agente está apagado (actívalo en Agente)" };

  const kb = await db
    .select()
    .from(schema.kbEntry)
    .where(eq(schema.kbEntry.organizationId, c.organizationId))
    .orderBy(asc(schema.kbEntry.createdAt))
    .limit(30);
  const kbText = kb
    .map((k) => (k.kind === "qa" ? `P: ${k.question}\nR: ${k.answer}` : k.content))
    .filter(Boolean)
    .join("\n\n")
    .slice(0, 6000);

  const postPreview = c.postId ? await getPostPreview(c.organizationId, c.channel, c.postId) : null;

  // Mismo criterio que el agente de DM (src/server/ai/prompts.ts): si el negocio armó un «Prompt completo» (modo raw),
  // ese texto manda sobre persona/tono/keyInfo/doNot/instructions. Si no, el bloque editorial de siempre.
  const editorialBlock =
    profile.promptMode === "raw" && profile.rawPrompt?.trim()
      ? profile.rawPrompt.trim()
      : [
          profile.persona && `Personalidad: ${profile.persona}`,
          profile.tone && `Tono: ${profile.tone}`,
          profile.keyInfo && `Datos del negocio: ${profile.keyInfo}`,
          profile.instructions && `Instrucciones del negocio: ${profile.instructions}`,
          profile.doNot && `NUNCA: ${profile.doNot}`,
        ]
          .filter(Boolean)
          .join("\n\n");

  return { ok: true, ctx: { profile, editorialBlock, kbText, postText: postPreview?.text ?? null } };
}
