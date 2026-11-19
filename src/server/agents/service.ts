import { and, count, eq } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { getOperator } from "@/lib/operator";
import { newId } from "@/lib/db/ids";
import { CHANNEL_ORDER } from "@/lib/channels";
import { getAgent, listAgents, listChannelAssignments } from "@/server/agents/resolve";

type AgentSummary = {
  id: string;
  name: string;
  isPrimary: boolean;
  enabled: boolean;
  /** Canales que atiende: los que tiene asignados y, para el principal, también los que no tienen agente. */
  channels: string[];
};

type AgentsOverview = {
  agents: AgentSummary[];
  maxAgents: number;
  canCreate: boolean;
  /** Canal → id del agente que lo atiende (todos los canales, ya resueltos). */
  channelAgent: Record<string, string>;
};

export async function getAgentsOverview(organizationId: string): Promise<AgentsOverview> {
  const [agents, assigned, org] = await Promise.all([
    listAgents(organizationId),
    listChannelAssignments(organizationId),
    getDb()
      .select({ maxAgents: schema.organization.maxAgents })
      .from(schema.organization)
      .where(eq(schema.organization.id, organizationId))
      .limit(1),
  ]);
  const maxAgents = Math.max(1, org[0]?.maxAgents ?? 1);
  const primary = agents.find((a) => a.isPrimary) ?? agents[0];
  const ids = new Set(agents.map((a) => a.id));
  const channelAgent: Record<string, string> = {};
  for (const ch of CHANNEL_ORDER) {
    const a = assigned[ch];
    const resolved = a && ids.has(a) ? a : primary?.id;
    if (resolved) channelAgent[ch] = resolved;
  }
  return {
    agents: agents.map((a) => ({
      id: a.id,
      name: a.name,
      isPrimary: a.isPrimary,
      enabled: a.enabled,
      channels: CHANNEL_ORDER.filter((ch) => channelAgent[ch] === a.id),
    })),
    maxAgents,
    canCreate: agents.length < maxAgents,
    channelAgent,
  };
}

type CreateAgentResult =
  | { ok: true; id: string }
  | { ok: false; code: "limit" | "name_taken"; message: string; maxAgents: number };

/**
 * Crea un agente extra (apagado) si el plan del negocio lo permite. En blanco, o con el prompt de partida que se le pase
 * (`rawPrompt`: texto ya armado por quien llama; este módulo no sabe de dónde viene).
 */
export async function createAgent(
  organizationId: string,
  name: string,
  opts: { rawPrompt?: string | null } = {}
): Promise<CreateAgentResult> {
  const db = getDb();
  const [org] = await db
    .select({ maxAgents: schema.organization.maxAgents })
    .from(schema.organization)
    .where(eq(schema.organization.id, organizationId))
    .limit(1);
  const maxAgents = Math.max(1, org?.maxAgents ?? 1);
  const rows = await db
    .select({ n: count() })
    .from(schema.agentProfile)
    .where(eq(schema.agentProfile.organizationId, organizationId));
  const current = rows[0]?.n ?? 0;
  if (current >= maxAgents) {
    return {
      ok: false,
      code: "limit",
      maxAgents,
      message:
        maxAgents === 1
          ? `Tu plan incluye 1 agente. Pide a ${getOperator().shortName} que habilite más agentes.`
          : `Tu plan incluye ${maxAgents} agentes y ya los tienes. Pide a ${getOperator().shortName} que habilite más.`,
    };
  }
  const clean = name.trim();
  const taken = (await listAgents(organizationId)).some((a) => a.name.trim().toLowerCase() === clean.toLowerCase());
  if (taken) return { ok: false, code: "name_taken", maxAgents, message: "Ya hay un agente con ese nombre." };
  const id = newId("agentProfile");
  await db.insert(schema.agentProfile).values({
    id,
    organizationId,
    name: clean,
    isPrimary: false,
    enabled: false,
    ...(opts.rawPrompt?.trim() ? { promptMode: "raw" as const, rawPrompt: opts.rawPrompt } : {}),
  });
  return { ok: true, id };
}

type DeleteAgentResult = { ok: true } | { ok: false; code: "not_found" | "primary"; message: string };

/** Borra un agente extra. Sus canales vuelven al principal (cascada de `agent_channel`). El principal no se borra. */
export async function deleteAgent(organizationId: string, agentId: string): Promise<DeleteAgentResult> {
  const a = await getAgent(organizationId, { agentId });
  if (!a) return { ok: false, code: "not_found", message: "El agente no existe" };
  if (a.isPrimary) return { ok: false, code: "primary", message: "El agente principal no se puede borrar" };
  await getDb()
    .delete(schema.agentProfile)
    .where(and(eq(schema.agentProfile.organizationId, organizationId), eq(schema.agentProfile.id, agentId)));
  return { ok: true };
}

type AssignResult = { ok: true } | { ok: false; code: "bad_channel" | "not_found"; message: string };

/**
 * Pone UN agente a un canal (un canal nunca tiene dos). `agentId = null` o el principal = sin asignación explícita (el
 * canal usa el principal). Un agente puede estar en varios canales.
 */
export async function assignChannel(organizationId: string, channel: string, agentId: string | null): Promise<AssignResult> {
  if (!(CHANNEL_ORDER as readonly string[]).includes(channel)) {
    return { ok: false, code: "bad_channel", message: "Ese canal no existe" };
  }
  const db = getDb();
  const target = agentId ? await getAgent(organizationId, { agentId }) : undefined;
  if (agentId && !target) return { ok: false, code: "not_found", message: "El agente no existe" };
  if (!target || target.isPrimary) {
    await db
      .delete(schema.agentChannel)
      .where(and(eq(schema.agentChannel.organizationId, organizationId), eq(schema.agentChannel.channel, channel)));
    return { ok: true };
  }
  await db
    .insert(schema.agentChannel)
    .values({ id: newId("agentChannel"), organizationId, channel, agentProfileId: target.id })
    .onConflictDoUpdate({
      target: [schema.agentChannel.organizationId, schema.agentChannel.channel],
      set: { agentProfileId: target.id },
    });
  return { ok: true };
}
