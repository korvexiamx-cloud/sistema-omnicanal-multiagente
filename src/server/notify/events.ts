import { CHANNEL_LABEL } from "@/lib/channels";
import { and, desc, eq } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { getEnv } from "@/lib/env";
import { labelInTz } from "@/lib/time/slots";
import { getSettings } from "@/server/agenda/settings";
import { notifyTeam } from "@/server/notify/team-telegram";

/**
 * Avisos por Telegram al equipo de lo que pasa en el negocio (cita agendada, pago recibido). Mejor esfuerzo: jamás
 * lanzan ni bloquean la operación que los dispara. A quién llega cada uno lo decide `notify_config` (Agente de IA →
 * Modo staff → Avisos por Telegram).
 */

/** Una cita nueva: quién, cuándo, qué servicio y con quién. Llega a quien la atiende (y a lo que el negocio haya elegido). */
export async function notifyBookingCreated(
  organizationId: string,
  booking: { professionalId: string | null; scheduledAt: Date; serviceName: string | null },
  ctx: { contactName: string; timezone: string; professionalName: string | null }
): Promise<void> {
  try {
    const pro = booking.professionalId
      ? await getDb()
          .select({ userId: schema.agendaProfessional.userId })
          .from(schema.agendaProfessional)
          .where(
            and(
              eq(schema.agendaProfessional.organizationId, organizationId),
              eq(schema.agendaProfessional.id, booking.professionalId)
            )
          )
          .limit(1)
          .then((r) => r[0] ?? null)
      : null;
    const text = [
      "📅 Nueva cita agendada",
      `👤 ${ctx.contactName || "Un cliente"}`,
      `🗓️ ${labelInTz(booking.scheduledAt.toISOString(), ctx.timezone)}`,
      booking.serviceName ? `📋 ${booking.serviceName}` : null,
      ctx.professionalName ? `👤 Con ${ctx.professionalName}` : null,
      `👉 ${getEnv().APP_BASE_URL.replace(/\/$/, "")}/seguimiento/citas`,
    ]
      .filter(Boolean)
      .join("\n");
    await notifyTeam(organizationId, "booking", text, { userId: pro?.userId ?? null });
  } catch (err) {
    console.warn("[notificación] aviso de cita falló:", err);
  }
}

/** Un pago recibido (link de Stripe o manual). Llega a quien atiende el chat del cliente (y a lo que el negocio haya elegido). */
export async function notifyPaymentReceived(
  organizationId: string,
  input: { contactId: string; amountText: string; how: "link" | "manual" }
): Promise<void> {
  try {
    const db = getDb();
    const contact = await db
      .select({ name: schema.contact.name })
      .from(schema.contact)
      .where(and(eq(schema.contact.organizationId, organizationId), eq(schema.contact.id, input.contactId)))
      .limit(1)
      .then((r) => r[0] ?? null);
    const conv = await db
      .select({
        id: schema.conversation.id,
        assignedUserId: schema.conversation.assignedUserId,
        assignedTeamId: schema.conversation.assignedTeamId,
      })
      .from(schema.conversation)
      .where(and(eq(schema.conversation.organizationId, organizationId), eq(schema.conversation.contactId, input.contactId)))
      .orderBy(desc(schema.conversation.createdAt))
      .limit(1)
      .then((r) => r[0] ?? null);
    const text = [
      `💰 Pago recibido: ${input.amountText}`,
      `👤 ${contact?.name ?? "Un cliente"}`,
      input.how === "link" ? "🔗 Por link de pago" : "✍️ Registrado a mano",
      conv ? `👉 ${getEnv().APP_BASE_URL.replace(/\/$/, "")}/comunicacion/bandeja?conversation=${conv.id}` : null,
    ]
      .filter(Boolean)
      .join("\n");
    await notifyTeam(organizationId, "payment", text, { userId: conv?.assignedUserId, teamId: conv?.assignedTeamId });
  } catch (err) {
    console.warn("[notificación] aviso de pago falló:", err);
  }
}

/* ───────── Avisos agregados después: apagados de fábrica (ver `lib/notify-config.ts`) ───────── */

const baseUrl = () => getEnv().APP_BASE_URL.replace(/\/$/, "");

async function bookingNoticeData(organizationId: string, bookingId: string) {
  const db = getDb();
  const b = await db
    .select()
    .from(schema.booking)
    .where(and(eq(schema.booking.organizationId, organizationId), eq(schema.booking.id, bookingId)))
    .limit(1)
    .then((r) => r[0] ?? null);
  if (!b || b.kind !== "session" || b.isTest) return null;
  const [contact, pro, settings] = await Promise.all([
    b.contactId
      ? db
          .select({ name: schema.contact.name })
          .from(schema.contact)
          .where(eq(schema.contact.id, b.contactId))
          .limit(1)
          .then((r) => r[0] ?? null)
      : Promise.resolve(null),
    b.professionalId
      ? db
          .select({ userId: schema.agendaProfessional.userId, name: schema.agendaProfessional.name })
          .from(schema.agendaProfessional)
          .where(eq(schema.agendaProfessional.id, b.professionalId))
          .limit(1)
          .then((r) => r[0] ?? null)
      : Promise.resolve(null),
    getSettings(organizationId).catch(() => null),
  ]);
  return { booking: b, contactName: contact?.name ?? "", pro, timezone: settings?.timezone ?? "America/Mexico_City" };
}

function bookingNoticeLines(
  title: string,
  d: NonNullable<Awaited<ReturnType<typeof bookingNoticeData>>>,
  extra?: string | null
): string {
  return [
    title,
    `👤 ${d.contactName || "Un cliente"}`,
    `🗓️ ${labelInTz(d.booking.scheduledAt.toISOString(), d.timezone)}`,
    d.booking.serviceName ? `📋 ${d.booking.serviceName}` : null,
    d.pro?.name ? `👤 Con ${d.pro.name}` : null,
    extra ?? null,
    `👉 ${baseUrl()}/seguimiento/citas`,
  ]
    .filter(Boolean)
    .join("\n");
}

/** Una cita se canceló. Llega a quien la atendía (y a lo que el negocio haya elegido). */
export async function notifyBookingCancelled(
  organizationId: string,
  bookingId: string,
  reason?: string | null
): Promise<void> {
  try {
    const d = await bookingNoticeData(organizationId, bookingId);
    if (!d) return;
    await notifyTeam(
      organizationId,
      "booking_cancelled",
      bookingNoticeLines("❌ Cita cancelada", d, reason ? `📝 Motivo: ${reason}` : null),
      { userId: d.pro?.userId ?? null }
    );
  } catch (err) {
    console.warn("[notificación] aviso de cita cancelada falló:", err);
  }
}

/** Una cita cambió de horario o de persona. */
export async function notifyBookingMoved(
  organizationId: string,
  bookingId: string,
  opts: { professionalChanged?: boolean; reason?: string | null } = {}
): Promise<void> {
  try {
    const d = await bookingNoticeData(organizationId, bookingId);
    if (!d) return;
    await notifyTeam(
      organizationId,
      "booking_moved",
      bookingNoticeLines(
        "🔄 Cita reagendada",
        d,
        [opts.professionalChanged ? "🔁 Cambió de persona" : null, opts.reason ? `📝 Motivo: ${opts.reason}` : null]
          .filter(Boolean)
          .join("\n") || null
      ),
      { userId: d.pro?.userId ?? null }
    );
  } catch (err) {
    console.warn("[notificación] aviso de cita reagendada falló:", err);
  }
}


/** Alguien que no estaba en el CRM escribió por primera vez. */
export async function notifyNewContact(
  organizationId: string,
  input: { contactId: string; name: string; channel: string; conversationId: string; isTest?: boolean }
): Promise<void> {
  try {
    if (input.isTest) return;
    const text = [
      "🆕 Escribe un cliente nuevo",
      `👤 ${input.name || "Sin nombre"}`,
      `📲 Por ${(CHANNEL_LABEL as Record<string, string>)[input.channel] ?? input.channel}`,
      `👉 ${baseUrl()}/comunicacion/bandeja?conversation=${input.conversationId}`,
    ].join("\n");
    await notifyTeam(organizationId, "new_contact", text, {});
  } catch (err) {
    console.warn("[notificación] aviso de cliente nuevo falló:", err);
  }
}

/** Un trato se ganó (el contacto pasó a una etapa «ganada»). */
export async function notifyDealWon(organizationId: string, leadId: string): Promise<void> {
  try {
    const db = getDb();
    const row = await db
      .select({
        name: schema.contact.name,
        contactId: schema.contact.id,
        amountCents: schema.lead.amountCents,
        currency: schema.lead.currency,
      })
      .from(schema.lead)
      .innerJoin(schema.contact, eq(schema.contact.id, schema.lead.contactId))
      .where(and(eq(schema.lead.organizationId, organizationId), eq(schema.lead.id, leadId)))
      .limit(1)
      .then((r) => r[0] ?? null);
    if (!row) return;
    const conv = await db
      .select({ id: schema.conversation.id, userId: schema.conversation.assignedUserId, teamId: schema.conversation.assignedTeamId })
      .from(schema.conversation)
      .where(and(eq(schema.conversation.organizationId, organizationId), eq(schema.conversation.contactId, row.contactId)))
      .orderBy(desc(schema.conversation.createdAt))
      .limit(1)
      .then((r) => r[0] ?? null);
    const amount =
      typeof row.amountCents === "number" && row.amountCents > 0
        ? (row.amountCents / 100).toLocaleString("es-MX", { style: "currency", currency: row.currency || "MXN" })
        : null;
    const text = [
      "🏆 Trato ganado",
      `👤 ${row.name || "Un cliente"}`,
      amount ? `💰 ${amount}` : null,
      conv ? `👉 ${baseUrl()}/comunicacion/bandeja?conversation=${conv.id}` : null,
    ]
      .filter(Boolean)
      .join("\n");
    await notifyTeam(organizationId, "deal_won", text, { userId: conv?.userId, teamId: conv?.teamId });
  } catch (err) {
    console.warn("[notificación] aviso de trato ganado falló:", err);
  }
}

/** Se creó un ticket. Llega a quien lo tiene asignado (y a lo que el negocio haya elegido). */
export async function notifyTicketCreated(
  organizationId: string,
  t: { number: number; title: string; priority: string; assignedToUserId: string | null; source: string }
): Promise<void> {
  try {
    const text = [
      `🎫 Ticket #${t.number}`,
      t.title,
      `⚡ Prioridad ${t.priority}${t.source === "ai" ? " · lo registró el agente" : ""}`,
      `👉 ${baseUrl()}/seguimiento/tickets`,
    ].join("\n");
    await notifyTeam(organizationId, "ticket", text, { userId: t.assignedToUserId });
  } catch (err) {
    console.warn("[notificación] aviso de ticket falló:", err);
  }
}

/** Un cliente quiso agendar un día cerrado o una hora fuera del horario: el dueño decide si abre horario extra. */
export async function notifyBookingOutOfRange(
  organizationId: string,
  input: {
    conversationId: string;
    contactName: string;
    whenLabel: string;
    reason: "closed_day" | "outside_hours";
    userId?: string | null;
    teamId?: string | null;
  }
): Promise<void> {
  try {
    const text = [
      "⏰ Intento de cita fuera de horario",
      `👤 ${input.contactName || "Un cliente"}`,
      `🗓️ Pidió ${input.whenLabel}`,
      input.reason === "closed_day" ? "📌 Ese día no hay atención." : "📌 Esa hora está fuera de tu horario.",
      "💡 Puedes abrir horario extra desde Citas (clic en un espacio vacío → Horario extra).",
      `👉 ${baseUrl()}/comunicacion/bandeja?conversation=${input.conversationId}`,
    ].join("\n");
    await notifyTeam(organizationId, "booking_out_of_range", text, { userId: input.userId, teamId: input.teamId });
  } catch (err) {
    console.warn("[notificación] aviso de intento fuera de horario falló:", err);
  }
}

/** Comentarios de Facebook/Instagram que siguen sin respuesta (resumen; no uno por comentario). */
export async function notifyCommentsPending(
  organizationId: string,
  input: { count: number; oldestHours: number }
): Promise<void> {
  try {
    const text = [
      `💬 ${input.count} ${input.count === 1 ? "comentario sin responder" : "comentarios sin responder"}`,
      `⏳ El más viejo lleva ${input.oldestHours} h`,
      `👉 ${baseUrl()}/comunicacion/comentarios`,
    ].join("\n");
    await notifyTeam(organizationId, "comments_pending", text, {});
  } catch (err) {
    console.warn("[notificación] aviso de comentarios pendientes falló:", err);
  }
}

/** Chats que el agente pasó a una persona y siguen sin atenderse (resumen; no uno por chat). */
export async function notifyHandoffPending(
  organizationId: string,
  input: { count: number; oldestHours: number }
): Promise<void> {
  try {
    const text = [
      `🙋 ${input.count} ${input.count === 1 ? "chat entregado sin atender" : "chats entregados sin atender"}`,
      `⏳ El más viejo lleva ${input.oldestHours} h esperando`,
      `👉 ${baseUrl()}/comunicacion/bandeja`,
    ].join("\n");
    await notifyTeam(organizationId, "handoff_pending", text, {});
  } catch (err) {
    console.warn("[notificación] aviso de chats sin atender falló:", err);
  }
}
