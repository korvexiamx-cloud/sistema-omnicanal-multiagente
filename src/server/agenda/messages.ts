import { eq } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import {
  parseFixedAttachments,
  parseFixedMessages,
  type FixedAttachments,
  type FixedMessages,
} from "@/lib/fixed-messages";
import { getAgent } from "@/server/agents/resolve";

type Selector = { channel?: string | null; conversationId?: string | null };

/**
 * El agente del canal (cada agente puede tener sus textos fijos): con `channel` o `conversationId` sale el del agente
 * que atiende esa conversación; sin ninguno, el principal.
 */
async function agentFor(organizationId: string, sel: Selector) {
  let channel = sel.channel ?? null;
  if (!channel && sel.conversationId) {
    const c = await getDb()
      .select({ channel: schema.conversation.channel })
      .from(schema.conversation)
      .where(eq(schema.conversation.id, sel.conversationId))
      .limit(1);
    channel = c[0]?.channel ?? null;
  }
  return getAgent(organizationId, { channel });
}

/** Textos fijos que el negocio cambió (despedida, cancelar, reagendar, propuesta de persona); vacío = los de siempre. */
export async function loadFixedMessages(organizationId: string, sel: Selector = {}): Promise<FixedMessages> {
  try {
    const agent = await agentFor(organizationId, sel);
    return parseFixedMessages(agent?.fixedMessages ?? null);
  } catch {
    return parseFixedMessages(null);
  }
}

/** Ids de los mensajes fijos de fábrica que el negocio quitó de la lista; vacío si ninguno (o si algo falla). */
export async function loadHiddenFixed(organizationId: string, sel: Selector = {}): Promise<string[]> {
  try {
    const agent = await agentFor(organizationId, sel);
    const raw = agent?.hiddenFixed;
    return Array.isArray(raw) ? raw.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

/** Adjuntos de esos textos fijos (imagen, PDF, enlace, producto…), por id; si algo falla, ninguno: el texto sale igual. */
export async function loadFixedAttachments(organizationId: string, sel: Selector = {}): Promise<FixedAttachments> {
  try {
    const agent = await agentFor(organizationId, sel);
    return parseFixedAttachments(agent?.fixedAttachments ?? null);
  } catch {
    return {};
  }
}
