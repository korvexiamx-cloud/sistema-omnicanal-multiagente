import { and, eq, gte, inArray, sql } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";

/**
 * Asignación automática por turnos (Ajustes → Equipo): la conversación nueva
 * va al siguiente agente de la lista. Si ya trae un equipo, solo rotan los
 * miembros de ese equipo. El cursor se incrementa con un UPDATE atómico, así
 * dos mensajes simultáneos no caen en el mismo agente.
 */
export async function autoAssignConversation(
  organizationId: string,
  conversationId: string,
  teamId: string | null
): Promise<string | null> {
  const db = getDb();

  const org = await db
    .select({
      auto: schema.organization.autoAssign,
      mode: schema.organization.assignMode,
      fixedUserId: schema.organization.assignFixedUserId,
    })
    .from(schema.organization)
    .where(eq(schema.organization.id, organizationId))
    .limit(1);
  if (!org[0]?.auto) return null;

  const candidates = teamId
    ? await db
        .select({ userId: schema.teamMember.userId })
        .from(schema.teamMember)
        .where(eq(schema.teamMember.teamId, teamId))
    : await db
        .select({ userId: schema.member.userId })
        .from(schema.member)
        .where(eq(schema.member.organizationId, organizationId));
  const ids = candidates.map((c) => c.userId).sort();
  if (ids.length === 0) return null;

  // «Siempre a una misma persona»: va a ella si sigue siendo del equipo; si no, por turnos.
  // «Con quien tenga la cita»: antes de que haya cita rota por turnos; al agendar, el chat pasa al profesional.
  const mode = org[0]?.mode ?? "turnos";
  const fixed = mode === "fijo" ? org[0]?.fixedUserId : null;
  const fixedValid =
    fixed &&
    (
      await db
        .select({ id: schema.member.id })
        .from(schema.member)
        .where(and(eq(schema.member.organizationId, organizationId), eq(schema.member.userId, fixed)))
        .limit(1)
    ).length > 0;
  const userId = fixedValid ? fixed : await pickAgent(organizationId, ids, mode);

  await db
    .update(schema.conversation)
    .set({ assignedUserId: userId })
    .where(eq(schema.conversation.id, conversationId));
  return userId;
}

/** Pura: quién le toca en el turno `turn` (rotación sobre la lista ordenada). */
export function pickTurn(sortedIds: string[], turn: number): string {
  return sortedIds[((turn % sortedIds.length) + sortedIds.length) % sortedIds.length]!;
}

/** Elige al agente según el modo de Ajustes → Equipo. `ids` viene ordenada y no vacía. */
async function pickAgent(organizationId: string, ids: string[], mode: string): Promise<string> {
  const db = getDb();
  if (mode === "aleatorio") return ids[Math.floor(Math.random() * ids.length)]!;
  if (mode === "menos_asignadas") {
    // Conversaciones con actividad en los últimos 7 días, por agente.
    const since = new Date(Date.now() - 7 * 24 * 3600 * 1000);
    const rows = await db
      .select({ userId: schema.conversation.assignedUserId, n: sql<number>`count(*)::int` })
      .from(schema.conversation)
      .where(
        and(
          eq(schema.conversation.organizationId, organizationId),
          inArray(schema.conversation.assignedUserId, ids),
          gte(schema.conversation.lastMessageAt, since)
        )
      )
      .groupBy(schema.conversation.assignedUserId);
    const load = new Map(rows.map((r) => [r.userId, r.n]));
    return [...ids].sort((a, b) => (load.get(a) ?? 0) - (load.get(b) ?? 0))[0]!;
  }
  const bumped = await db
    .update(schema.organization)
    .set({ assignCursor: sql`${schema.organization.assignCursor} + 1` })
    .where(eq(schema.organization.id, organizationId))
    .returning({ cursor: schema.organization.assignCursor });
  return pickTurn(ids, (bumped[0]?.cursor ?? 1) - 1);
}
