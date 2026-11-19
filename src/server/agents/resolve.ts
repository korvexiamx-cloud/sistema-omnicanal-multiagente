import { and, asc, desc, eq, sql, type SQL } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";

/**
 * Varios agentes por negocio — quién es quién.
 *
 * - PRINCIPAL (`agent_profile.is_primary`): el de siempre. Es el que se usa para lo que es del negocio entero (modo
 *   staff, avisos al equipo, plantilla de propuesta, API del bot, Laboratorio) y para todo canal que no tenga agente
 *   asignado.
 * - Un CANAL tiene UN agente (`agent_channel`, índice único por organización+canal); un agente puede atender varios
 *   canales. Con un solo agente en el negocio (lo normal) todo se resuelve al principal: nada cambia.
 */

export type AgentRow = typeof schema.agentProfile.$inferSelect;

/** Cuál agente: uno concreto, el de un canal, o (sin nada) el principal. */
type AgentSelector = { agentId?: string | null; channel?: string | null };

/**
 * Fragmento SQL: el id del agente que atiende `channel` en la organización — la asignación del canal o, si no hay, el
 * principal (o, en último caso, el más antiguo). Sirve para JOIN (`eq(agentProfile.id, agentIdForChannelSql(...))`).
 */
export function agentIdForChannelSql(organizationIdCol: SQL | unknown, channelCol: SQL | unknown): SQL {
  return sql`coalesce(
    (select ac.agent_profile_id from agent_channel ac where ac.organization_id = ${organizationIdCol} and ac.channel = ${channelCol} limit 1),
    (select ap.id from agent_profile ap where ap.organization_id = ${organizationIdCol} order by ap.is_primary desc, ap.created_at asc limit 1)
  )`;
}

/** Condición de la fila del agente pedido (siempre acotada a la organización). */
export function agentCondition(organizationId: string, sel: AgentSelector = {}): SQL {
  const org = eq(schema.agentProfile.organizationId, organizationId);
  if (sel.agentId) return and(org, eq(schema.agentProfile.id, sel.agentId))!;
  if (sel.channel) return and(org, eq(schema.agentProfile.id, agentIdForChannelSql(organizationId, sel.channel)))!;
  return and(org, eq(schema.agentProfile.isPrimary, true))!;
}

/** El agente pedido, o undefined si no existe. Un `agentId` de otra organización no se encuentra. */
export async function getAgent(organizationId: string, sel: AgentSelector = {}): Promise<AgentRow | undefined> {
  const rows = await getDb()
    .select()
    .from(schema.agentProfile)
    .where(agentCondition(organizationId, sel))
    .orderBy(desc(schema.agentProfile.isPrimary), asc(schema.agentProfile.createdAt))
    .limit(1);
  if (rows[0]) return rows[0];
  // Sin principal marcado (no debería pasar): el más antiguo del negocio.
  if (!sel.agentId) {
    const any = await getDb()
      .select()
      .from(schema.agentProfile)
      .where(eq(schema.agentProfile.organizationId, organizationId))
      .orderBy(asc(schema.agentProfile.createdAt))
      .limit(1);
    return any[0];
  }
  return undefined;
}

/** El agente principal. */
export const getPrimaryAgent = (organizationId: string) => getAgent(organizationId);

/** Todos los agentes del negocio: el principal primero, luego por antigüedad. */
export async function listAgents(organizationId: string): Promise<AgentRow[]> {
  return getDb()
    .select()
    .from(schema.agentProfile)
    .where(eq(schema.agentProfile.organizationId, organizationId))
    .orderBy(desc(schema.agentProfile.isPrimary), asc(schema.agentProfile.createdAt));
}

/** Canal → id del agente asignado (solo los que tienen asignación explícita). */
export async function listChannelAssignments(organizationId: string): Promise<Record<string, string>> {
  const rows = await getDb()
    .select({ channel: schema.agentChannel.channel, agentId: schema.agentChannel.agentProfileId })
    .from(schema.agentChannel)
    .where(eq(schema.agentChannel.organizationId, organizationId));
  return Object.fromEntries(rows.map((r) => [r.channel, r.agentId]));
}

/** El agente que atiende una conversación (por el canal de la conversación). */
export async function getAgentForConversation(organizationId: string, conversationId: string): Promise<AgentRow | undefined> {
  const rows = await getDb()
    .select({ channel: schema.conversation.channel })
    .from(schema.conversation)
    .where(and(eq(schema.conversation.id, conversationId), eq(schema.conversation.organizationId, organizationId)))
    .limit(1);
  return getAgent(organizationId, { channel: rows[0]?.channel ?? null });
}
