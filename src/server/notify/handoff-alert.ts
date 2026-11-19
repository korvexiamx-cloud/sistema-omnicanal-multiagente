import { CHANNEL_LABEL } from "@/lib/channels";
import { and, eq } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { getEnv } from "@/lib/env";
import { handoffReasonLabel } from "@/lib/handoff-reasons";
import { notifyTeam } from "@/server/notify/team-telegram";

/** Un contacto no vuelve a generar aviso antes de esto (anti-spam). */
export const HANDOFF_ALERT_COOLDOWN_MS = 30 * 60_000;

const lastAlertAt = new Map<string, number>();

/**
 * Reserva el aviso de un contacto. Devuelve false si ya se avisó dentro de la
 * ventana. En memoria a propósito (Constitución II: sin colas externas): un
 * reinicio solo puede dejar pasar un aviso de más, nunca perder uno.
 */
export function claimHandoffAlert(key: string, now = Date.now()): boolean {
  const last = lastAlertAt.get(key);
  if (last !== undefined && now - last < HANDOFF_ALERT_COOLDOWN_MS) return false;
  lastAlertAt.set(key, now);
  if (lastAlertAt.size > 5000) {
    for (const [k, t] of lastAlertAt) {
      if (now - t >= HANDOFF_ALERT_COOLDOWN_MS) lastAlertAt.delete(k);
    }
  }
  return true;
}


/**
 * Aviso por Telegram al dueño cuando una conversación pasa a una persona:
 * nombre, teléfono/canal, motivo y resumen. Un aviso por escalamiento y por
 * contacto cada 30 min. Mejor esfuerzo: jamás lanza ni bloquea el handoff.
 */
export async function notifyHandoffAlert(input: {
  organizationId: string;
  conversationId: string;
  reason: string;
}): Promise<void> {
  try {
    const db = getDb();
    const conv = await db
      .select({
        isTest: schema.conversation.isTest,
        contactId: schema.conversation.contactId,
        channel: schema.conversation.channel,
        assignedUserId: schema.conversation.assignedUserId,
        assignedTeamId: schema.conversation.assignedTeamId,
      })
      .from(schema.conversation)
      .where(
        and(
          eq(schema.conversation.id, input.conversationId),
          eq(schema.conversation.organizationId, input.organizationId)
        )
      )
      .limit(1)
      .then((r) => r[0]);
    if (!conv || conv.isTest) return;
    if (!claimHandoffAlert(`${input.organizationId}:${conv.contactId}`)) return;

    const contact = await db
      .select({ name: schema.contact.name, phone: schema.contact.phone })
      .from(schema.contact)
      .where(eq(schema.contact.id, conv.contactId))
      .limit(1)
      .then((r) => r[0]);

    // El resumen lo arma el CÓDIGO con la memoria de la conversación (Ficha, lo mostrado, lo pendiente): sin modelo,
    // sin tokens y sin demora en cada escalamiento.
    // Import perezoso: la memoria arrastra la agenda y el pipeline, y este módulo se carga muy temprano.
    const { buildHandoffSummary, loadConversationMemory } = await import("@/server/ai/memory");
    const memory = await loadConversationMemory({
      organizationId: input.organizationId,
      conversationId: input.conversationId,
      contactId: conv.contactId,
    }).catch(() => null);
    const summary = buildHandoffSummary({
      lastClientText: memory?.lastClientText,
      ficha: memory?.ficha,
      shown: memory?.shown,
      pendingSlots: memory?.pendingSlots,
      pendingQuestion: memory?.pendingQuestion,
      booking: memory?.booking,
    });
    const channel = (CHANNEL_LABEL as Record<string, string>)[conv.channel] ?? conv.channel;
    const base = getEnv().APP_BASE_URL.replace(/\/$/, "");
    const text = [
      "🔔 Un cliente necesita atención humana",
      `👤 ${contact?.name ?? "Un cliente"}`,
      `📱 ${contact?.phone ? `${contact.phone} · ${channel}` : channel}`,
      `🎯 ${handoffReasonLabel(input.reason) ?? "Pasó a una persona"}`,
      `📝 ${summary}`,
      `👉 ${base}/comunicacion/bandeja?conversation=${input.conversationId}`,
    ].join("\n");
    await notifyTeam(input.organizationId, "handoff", text, { userId: conv.assignedUserId, teamId: conv.assignedTeamId });
  } catch (err) {
    console.warn("[notificación] aviso de handoff falló:", err);
  }
}
