import { and, desc, eq } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { scoped } from "@/lib/db/tenant";
import { blockReasonLabel, type BlockEventDto, type BlockInfo } from "@/lib/contact-block";
import { logAudit } from "@/server/audit/log";
import { publish } from "@/server/events/bus";

export class BlockError extends Error {
  constructor(
    public status: number,
    message: string
  ) {
    super(message);
  }
}

/** Contacto bloqueado (consulta puntual: la usan el agente, los barridos y los envíos). */
export async function isContactBlocked(organizationId: string, contactId: string): Promise<boolean> {
  const rows = await getDb()
    .select({ blockedAt: schema.contact.blockedAt })
    .from(schema.contact)
    .where(scoped(schema.contact.organizationId, organizationId, eq(schema.contact.id, contactId)))
    .limit(1);
  return rows[0]?.blockedAt != null;
}

/** Forma pública del bloqueo para una fila de contacto (null = no está bloqueado). */
export function toBlockInfo(c: {
  blockedAt: Date | null;
  blockedReason: string | null;
  blockedNote: string | null;
  blockedByName: string | null;
}): BlockInfo | null {
  if (!c.blockedAt) return null;
  return {
    at: c.blockedAt.toISOString(),
    reason: c.blockedReason ?? "otro",
    reasonLabel: blockReasonLabel(c.blockedReason),
    note: c.blockedNote,
    byName: c.blockedByName,
  };
}

async function actorName(organizationId: string, userId: string): Promise<string> {
  const rows = await getDb()
    .select({ name: schema.user.name, email: schema.user.email })
    .from(schema.user)
    .where(eq(schema.user.id, userId))
    .limit(1);
  return rows[0]?.name?.trim() || rows[0]?.email || "Alguien del equipo";
}

export async function blockContact(input: {
  organizationId: string;
  contactId: string;
  actorUserId: string;
  reason: string;
  note?: string | null;
}): Promise<void> {
  const db = getDb();
  const note = input.note?.trim() || null;
  const name = await actorName(input.organizationId, input.actorUserId);
  const now = new Date();
  const updated = await db
    .update(schema.contact)
    .set({
      blockedAt: now,
      blockedReason: input.reason,
      blockedNote: note,
      blockedByUserId: input.actorUserId,
      blockedByName: name,
      updatedAt: now,
    })
    .where(scoped(schema.contact.organizationId, input.organizationId, eq(schema.contact.id, input.contactId)))
    .returning({ id: schema.contact.id });
  if (!updated[0]) throw new BlockError(404, "Contacto no encontrado");
  // Lo pendiente de este contacto deja de contar como «no leído».
  await db
    .update(schema.conversation)
    .set({ unreadCount: 0 })
    .where(and(eq(schema.conversation.organizationId, input.organizationId), eq(schema.conversation.contactId, input.contactId)));
  await db.insert(schema.contactBlockEvent).values({
    id: newId("contactBlockEvent"),
    organizationId: input.organizationId,
    contactId: input.contactId,
    action: "block",
    reason: input.reason,
    note,
    actorUserId: input.actorUserId,
    actorName: name,
  });
  await logAudit({
    organizationId: input.organizationId,
    actor: { userId: input.actorUserId },
    action: "contact.block",
    entityType: "contact",
    entityId: input.contactId,
    metadata: { reason: input.reason, note },
  });
  await notifyChanged(input.organizationId, input.contactId);
}

export async function unblockContact(input: {
  organizationId: string;
  contactId: string;
  actorUserId: string;
}): Promise<void> {
  const db = getDb();
  const name = await actorName(input.organizationId, input.actorUserId);
  const updated = await db
    .update(schema.contact)
    .set({ blockedAt: null, blockedReason: null, blockedNote: null, blockedByUserId: null, blockedByName: null, updatedAt: new Date() })
    .where(scoped(schema.contact.organizationId, input.organizationId, eq(schema.contact.id, input.contactId)))
    .returning({ id: schema.contact.id });
  if (!updated[0]) throw new BlockError(404, "Contacto no encontrado");
  await db.insert(schema.contactBlockEvent).values({
    id: newId("contactBlockEvent"),
    organizationId: input.organizationId,
    contactId: input.contactId,
    action: "unblock",
    actorUserId: input.actorUserId,
    actorName: name,
  });
  await logAudit({
    organizationId: input.organizationId,
    actor: { userId: input.actorUserId },
    action: "contact.unblock",
    entityType: "contact",
    entityId: input.contactId,
  });
  await notifyChanged(input.organizationId, input.contactId);
}

/** Avisa a las pantallas abiertas (Bandeja, Contactos) para que se refresquen. */
async function notifyChanged(organizationId: string, contactId: string): Promise<void> {
  const convs = await getDb()
    .select({ id: schema.conversation.id })
    .from(schema.conversation)
    .where(and(eq(schema.conversation.organizationId, organizationId), eq(schema.conversation.contactId, contactId)))
    .catch(() => []);
  for (const c of convs) publish(organizationId, { type: "conversation.updated", data: { conversation: { id: c.id } } });
}

export async function listBlockHistory(organizationId: string, contactId: string): Promise<BlockEventDto[]> {
  const rows = await getDb()
    .select()
    .from(schema.contactBlockEvent)
    .where(
      and(
        eq(schema.contactBlockEvent.organizationId, organizationId),
        eq(schema.contactBlockEvent.contactId, contactId)
      )
    )
    .orderBy(desc(schema.contactBlockEvent.createdAt))
    .limit(50);
  return rows.map((r) => ({
    id: r.id,
    action: r.action,
    reason: r.reason,
    reasonLabel: r.reason ? blockReasonLabel(r.reason) : null,
    note: r.note,
    actorName: r.actorName,
    at: r.createdAt.toISOString(),
  }));
}
