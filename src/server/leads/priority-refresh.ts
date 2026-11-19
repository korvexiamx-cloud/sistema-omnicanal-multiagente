import { and, asc, eq, gte, inArray, isNotNull } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { autoPriority } from "@/lib/lead-priority";
import type { PriorityValue } from "@/lib/types";

/**
 * Recalcula y guarda `lead.priority` con la regla de `lib/lead-priority.ts` (la fuente única). Se guarda en vez de
 * calcularse al leer porque la Bandeja, Contactos y el tablero la leen de la fila: así las tres pantallas dicen lo
 * mismo. Solo escribe lo que cambió. Nunca lanza: un fallo aquí jamás debe tumbar quien lo llamó.
 */
export async function refreshLeadPriorities(organizationId: string, contactId?: string): Promise<void> {
  try {
    const db = getDb();
    const now = new Date();
    const stages = await db
      .select({
        id: schema.pipelineStage.id,
        kind: schema.pipelineStage.kind,
        isStaff: schema.pipelineStage.isStaff,
      })
      .from(schema.pipelineStage)
      .where(scoped(schema.pipelineStage.organizationId, organizationId))
      .orderBy(asc(schema.pipelineStage.position));
    const openRank = new Map<string, number>();
    for (const s of stages.filter((x) => x.kind === "open" && !x.isStaff)) openRank.set(s.id, openRank.size);
    const stageById = new Map(stages.map((s) => [s.id, s] as const));

    const leads = await db
      .select({
        id: schema.lead.id,
        contactId: schema.lead.contactId,
        stageId: schema.lead.stageId,
        priority: schema.lead.priority,
        priorityManual: schema.lead.priorityManual,
        lastActivityAt: schema.lead.lastActivityAt,
        createdAt: schema.lead.createdAt,
      })
      .from(schema.lead)
      .where(
        scoped(
          schema.lead.organizationId,
          organizationId,
          contactId ? eq(schema.lead.contactId, contactId) : undefined
        )
      );
    if (leads.length === 0) return;

    const upcoming = await db
      .selectDistinct({ contactId: schema.booking.contactId })
      .from(schema.booking)
      .where(
        scoped(
          schema.booking.organizationId,
          organizationId,
          and(
            eq(schema.booking.kind, "session"),
            eq(schema.booking.status, "agendada"),
            eq(schema.booking.isTest, false),
            gte(schema.booking.scheduledAt, now)
          )
        )
      );
    const upcomingContacts = new Set(upcoming.map((r) => r.contactId).filter((id): id is string => Boolean(id)));
    const pending = await db
      .selectDistinct({ leadId: schema.paymentLink.leadId })
      .from(schema.paymentLink)
      .where(scoped(schema.paymentLink.organizationId, organizationId, eq(schema.paymentLink.status, "created")));
    const pendingLeads = new Set(pending.map((r) => r.leadId));

    const handoffs = await db
      .selectDistinct({ contactId: schema.conversation.contactId })
      .from(schema.conversation)
      .where(
        scoped(
          schema.conversation.organizationId,
          organizationId,
          and(
            isNotNull(schema.conversation.handoffAt),
            inArray(schema.conversation.handoffReason, ["cliente", "modelo"]),
            eq(schema.conversation.isTest, false)
          )
        )
      );
    const handoffContacts = new Set(handoffs.map((r) => r.contactId));

    const changes = new Map<PriorityValue | null, string[]>();
    for (const l of leads) {
      if (l.priorityManual) continue;
      const stage = stageById.get(l.stageId);
      if (!stage) continue;
      const next = autoPriority({
        kind: stage.kind,
        isStaff: stage.isStaff,
        openRank: openRank.get(l.stageId) ?? 0,
        lastActivityAt: l.lastActivityAt ?? l.createdAt,
        hasUpcomingBooking: upcomingContacts.has(l.contactId),
        hasPendingPayment: pendingLeads.has(l.id),
        hasHumanHandoff: handoffContacts.has(l.contactId),
        now,
      });
      if (next === l.priority) continue;
      changes.set(next, [...(changes.get(next) ?? []), l.id]);
    }
    for (const [value, ids] of changes) {
      await db
        .update(schema.lead)
        .set({ priority: value, priorityUpdatedAt: value ? now : null })
        .where(scoped(schema.lead.organizationId, organizationId, inArray(schema.lead.id, ids)));
    }
  } catch (err) {
    console.error(`[prioridad] no se pudo recalcular: ${err}`);
  }
}

/** Todos los negocios, uno tras otro (el barrido periódico). */
export async function refreshAllLeadPriorities(): Promise<void> {
  const orgs = await getDb().select({ id: schema.organization.id }).from(schema.organization);
  for (const o of orgs) await refreshLeadPriorities(o.id);
}
