import { and, desc, eq } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { effectiveTemplate, renderConfirmation } from "@/lib/booking-confirmation";
import { describeBooking } from "@/server/agenda/service";
import { getSettings } from "@/server/agenda/settings";
import { SendError, sendText } from "@/server/inbox/send";
import { windowStateFor } from "@/server/channels/capabilities";
import { isChannel, type Channel } from "@/lib/channels";

type BookingRow = typeof schema.booking.$inferSelect;

/** Por qué NO se le pudo avisar al contacto (la pantalla lo dice; la cita ya quedó cancelada o movida). */
export type ContactNoticeFailure =
  | "no_contact" // un bloqueo o una cita sin contacto
  | "no_conversation" // el contacto no tiene chat por donde escribirle
  | "window_closed" // sin forma de mandarle texto libre: WhatsApp pasó 24 h; Instagram/Messenger pasaron 7 días
  | "blocked" // contacto bloqueado
  | "not_connected" // el canal no está conectado
  | "test" // conversación de prueba: nunca sale a un canal real
  | "error";

/** `channel` va cuando se sabe, para explicar la ventana de ESE canal («24 h en WhatsApp», «7 días en Instagram»…). */
export type ContactNotice = { sent: true } | { sent: false; reason: ContactNoticeFailure; channel?: Channel };

/**
 * Le avisa al CONTACTO de una cita que la cancelaron o la movieron desde el CRM, por el mismo chat por donde habla con
 * el negocio. El texto es el mensaje de cancelación / reagendamiento que el negocio ya configuró (o el de por defecto,
 * con los datos reales de la cita) y, si quien lo hizo escribió un mensaje para el cliente, va debajo.
 *
 * NUNCA lanza: la cita ya cambió y avisar es un extra; si no se pudo, se devuelve el motivo para decírselo a quien lo hizo.
 */
export async function noticeContactOfBookingChange(input: {
  organizationId: string;
  booking: BookingRow;
  kind: "cancel" | "reschedule";
  /** Mensaje opcional de quien cancela o mueve, dirigido al cliente. */
  clientMessage?: string | null;
  sentByUserId?: string | null;
}): Promise<ContactNotice> {
  const { booking } = input;
  let sentChannel: Channel | undefined;
  try {
    if (!booking.contactId || booking.kind !== "session") return { sent: false, reason: "no_contact" };
    const db = getDb();

    // El chat de la cita; si no la trae, el más reciente del contacto (nunca uno de prueba).
    let conversationId = booking.conversationId ?? null;
    if (!conversationId) {
      const latest = await db
        .select({ id: schema.conversation.id })
        .from(schema.conversation)
        .where(
          scoped(
            schema.conversation.organizationId,
            input.organizationId,
            and(eq(schema.conversation.contactId, booking.contactId), eq(schema.conversation.isTest, false))
          )
        )
        .orderBy(desc(schema.conversation.updatedAt))
        .limit(1);
      conversationId = latest[0]?.id ?? null;
    }
    if (!conversationId) return { sent: false, reason: "no_conversation" };

    // Antes de intentar: ¿se le puede escribir texto libre a este canal ahora? (WhatsApp 24 h; Instagram y Messenger 24 h
    // y, a mano, hasta 7 días con la etiqueta de agente humano; un anuncio puede ampliarla; Telegram y Correo sin límite).
    const conv = await db
      .select({
        channel: schema.conversation.channel,
        lastInboundAt: schema.conversation.lastInboundAt,
        adWindowUntil: schema.conversation.adWindowUntil,
        isTest: schema.conversation.isTest,
      })
      .from(schema.conversation)
      .where(scoped(schema.conversation.organizationId, input.organizationId, eq(schema.conversation.id, conversationId)))
      .limit(1)
      .then((r) => r[0]);
    const channel = conv && isChannel(conv.channel) ? conv.channel : undefined;
    if (conv?.isTest) return { sent: false, reason: "test", channel };
    if (conv && channel && windowStateFor(channel, { lastInboundAt: conv.lastInboundAt, adWindowUntil: conv.adWindowUntil }) === "closed") {
      return { sent: false, reason: "window_closed", channel };
    }

    const settings = await getSettings(input.organizationId);
    const data = await describeBooking(input.organizationId, booking);
    const custom = input.kind === "cancel" ? settings.cancelMessage : settings.rescheduleMessage;
    const body = renderConfirmation(effectiveTemplate(custom, input.kind), data);
    const text = [body, input.clientMessage?.trim()].filter(Boolean).join("\n\n");
    if (!text) return { sent: false, reason: "error" };

    sentChannel = channel;
    await sendText({
      conversationId,
      organizationId: input.organizationId,
      text,
      sentByUserId: input.sentByUserId ?? null,
    });
    return { sent: true };
  } catch (err) {
    if (err instanceof SendError) {
      const map: Partial<Record<SendError["code"], ContactNoticeFailure>> = {
        window_closed: "window_closed",
        contact_blocked: "blocked",
        not_connected: "not_connected",
        reconnect_required: "not_connected",
        sandbox_violation: "test",
      };
      return { sent: false, reason: map[err.code] ?? "error", ...(sentChannel ? { channel: sentChannel } : {}) };
    }
    console.warn("[citas] no se pudo avisar al contacto del cambio de su cita:", err);
    return { sent: false, reason: "error" };
  }
}
