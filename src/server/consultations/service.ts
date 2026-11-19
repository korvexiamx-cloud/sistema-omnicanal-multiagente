import { contactPhotoUrl } from "@/lib/contact-photo";
import { and, count, desc, eq, sql } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { scoped } from "@/lib/db/tenant";
import { publish } from "@/server/events/bus";
import { notifyOwnerViaTelegram } from "@/server/notify/owner-telegram";
import type { Channel } from "@/lib/channels";

/**
 * Bandeja «Ayúdame»: consultas del agente al dueño. Todo en BD; «pendiente»
 * (más de 15 min sin respuesta) se deriva de `created_at`, sin tarea de fondo.
 */

const PENDING_AFTER_MS = 15 * 60_000;

type ConsultationStatus = "open" | "answered" | "closed";
export type ConsultationFilter = ConsultationStatus | "all";

type ConsultationDto = {
  id: string;
  conversationId: string;
  contactId: string;
  contactName: string;
  contactPhotoUrl: string | null;
  channel: Channel;
  question: string;
  context: string;
  status: ConsultationStatus;
  /** Abierta hace más de 15 min. */
  pending: boolean;
  /** Una persona tomó la conversación (handoff o IA apagada): el agente ya no escribe. */
  withHuman: boolean;
  answer: string | null;
  createdAt: string;
  answeredAt: string | null;
};

const c = schema.agentConsultation;

function toDto(
  r: {
    consultation: typeof c.$inferSelect;
    contactName: string;
    contactPhotoPath: string | null;
    contactPhotoUpdatedAt: Date | null;
    channel: Channel;
    handoffAt: Date | null;
    aiEnabled: boolean;
  },
  now = Date.now()
): ConsultationDto {
  const x = r.consultation;
  return {
    id: x.id,
    conversationId: x.conversationId,
    contactId: x.contactId,
    contactName: r.contactName,
    contactPhotoUrl: contactPhotoUrl({
      id: x.contactId,
      photoPath: r.contactPhotoPath,
      photoUpdatedAt: r.contactPhotoUpdatedAt,
    }),
    channel: r.channel,
    question: x.question,
    context: x.context,
    status: x.status,
    pending: x.status === "open" && now - x.createdAt.getTime() > PENDING_AFTER_MS,
    withHuman: Boolean(r.handoffAt) || !r.aiEnabled,
    answer: x.answer,
    createdAt: x.createdAt.toISOString(),
    answeredAt: x.answeredAt?.toISOString() ?? null,
  };
}

const selectShape = {
  consultation: c,
  contactName: schema.contact.name,
  contactPhotoPath: schema.contact.photoPath,
  contactPhotoUpdatedAt: schema.contact.photoUpdatedAt,
  channel: schema.conversation.channel,
  handoffAt: schema.conversation.handoffAt,
  aiEnabled: schema.conversation.aiEnabled,
};

export async function listConsultations(
  organizationId: string,
  filter: ConsultationFilter
): Promise<ConsultationDto[]> {
  const rows = await getDb()
    .select(selectShape)
    .from(c)
    .innerJoin(schema.conversation, eq(schema.conversation.id, c.conversationId))
    .innerJoin(schema.contact, eq(schema.contact.id, c.contactId))
    .where(scoped(c.organizationId, organizationId, filter === "all" ? undefined : eq(c.status, filter)))
    .orderBy(desc(c.createdAt))
    .limit(200);
  return rows.map((r) => toDto(r));
}

export async function getConsultation(
  organizationId: string,
  id: string
): Promise<ConsultationDto | null> {
  const rows = await getDb()
    .select(selectShape)
    .from(c)
    .innerJoin(schema.conversation, eq(schema.conversation.id, c.conversationId))
    .innerJoin(schema.contact, eq(schema.contact.id, c.contactId))
    .where(scoped(c.organizationId, organizationId, eq(c.id, id)))
    .limit(1);
  return rows[0] ? toDto(rows[0]) : null;
}

export async function countConsultations(
  organizationId: string
): Promise<{ open: number; pending: number }> {
  const rows = await getDb()
    .select({
      open: count(),
      pending: sql<number>`count(*) filter (where ${c.createdAt} < now() - interval '15 minutes')`,
    })
    .from(c)
    .where(scoped(c.organizationId, organizationId, eq(c.status, "open")));
  return { open: Number(rows[0]?.open ?? 0), pending: Number(rows[0]?.pending ?? 0) };
}

/** La consulta abierta de una conversación (el agente no abre otra mientras exista). */
export async function getOpenConsultation(conversationId: string) {
  const rows = await getDb()
    .select()
    .from(c)
    .where(and(eq(c.conversationId, conversationId), eq(c.status, "open")))
    .limit(1);
  return rows[0] ?? null;
}

/** Crea la consulta y avisa. Si ya había una abierta devuelve esa (`created: false`). */
export async function openConsultation(input: {
  organizationId: string;
  conversationId: string;
  contactId: string;
  question: string;
  context?: string;
}): Promise<{ id: string; created: boolean }> {
  const existing = await getOpenConsultation(input.conversationId);
  if (existing) return { id: existing.id, created: false };
  const id = newId("agentConsultation");
  // El índice único parcial (una abierta por conversación) decide en la base: si otro turno ganó la carrera,
  // no se inserta nada y se devuelve la que ya existe.
  const inserted = await getDb()
    .insert(c)
    .values({
      id,
      organizationId: input.organizationId,
      conversationId: input.conversationId,
      contactId: input.contactId,
      question: input.question.trim().slice(0, 1000),
      context: (input.context ?? "").trim().slice(0, 2000),
    })
    .onConflictDoNothing()
    .returning({ id: c.id });
  if (inserted.length === 0) {
    const winner = await getOpenConsultation(input.conversationId);
    return { id: winner?.id ?? id, created: false };
  }
  publish(input.organizationId, { type: "consultation.updated", data: { consultationId: id } });
  void notifyOwner(input.organizationId, input.contactId, input.question);
  return { id, created: true };
}

/**
 * Marca como respondida SOLO si sigue abierta (UPDATE condicional): dos
 * personas contestando a la vez no duplican; la segunda recibe `null`.
 */
export async function markAnswered(
  organizationId: string,
  id: string,
  userId: string,
  answer: string
) {
  const rows = await getDb()
    .update(c)
    .set({ status: "answered", answer, answeredByUserId: userId, answeredAt: new Date() })
    .where(scoped(c.organizationId, organizationId, eq(c.id, id), eq(c.status, "open")))
    .returning();
  if (rows[0]) publish(organizationId, { type: "consultation.updated", data: { consultationId: id } });
  return rows[0] ?? null;
}

/** Cierra sin respuesta (p. ej. una persona tomó la conversación). */
export async function closeConsultation(organizationId: string, id: string): Promise<boolean> {
  const rows = await getDb()
    .update(c)
    .set({ status: "closed", answeredAt: new Date() })
    .where(scoped(c.organizationId, organizationId, eq(c.id, id), eq(c.status, "open")))
    .returning({ id: c.id });
  if (rows[0]) publish(organizationId, { type: "consultation.updated", data: { consultationId: id } });
  return Boolean(rows[0]);
}

/** Aviso al dueño por Telegram (mejor esfuerzo; el aviso principal es el contador en vivo). */
async function notifyOwner(organizationId: string, contactId: string, question: string) {
  const contact = await getDb()
    .select({ name: schema.contact.name })
    .from(schema.contact)
    .where(eq(schema.contact.id, contactId))
    .limit(1)
    .then((r) => r[0])
    .catch(() => undefined);
  await notifyOwnerViaTelegram(
    organizationId,
    `Ayúdame: ${contact?.name ?? "Un cliente"} preguntó algo que el agente no sabe.\n\n«${question.slice(0, 500)}»\n\nÁbrela en la Bandeja del CRM: la pregunta aparece arriba del panel de detalles y ahí la respondes.`
  );
}
