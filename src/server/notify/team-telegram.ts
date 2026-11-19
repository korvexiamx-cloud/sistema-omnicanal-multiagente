import { and, eq, inArray, sql } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { parseNotifyConfig, type NotifyEventId } from "@/lib/notify-config";
import { getTelegramCredentialsByOrg } from "@/server/telegram/credentials";
import { sendTelegramMessage } from "@/server/telegram/client";

import { agentCondition } from "@/server/agents/resolve";
/**
 * Aviso por Telegram al equipo según lo que el negocio configuró (`notify_config`): propietario, quien atiende el
 * caso, equipos y personas elegidas. Mejor esfuerzo: sin bot conectado o sin Telegram ID no se avisa, y un fallo
 * jamás bloquea la operación. Cada destinatario recibe el aviso una sola vez aunque esté en varias listas.
 */
export async function notifyTeam(
  organizationId: string,
  event: NotifyEventId,
  text: string,
  /** Quién atiende este caso: la persona (userId) y/o el equipo al que está asignado. */
  who: { userId?: string | null; teamId?: string | null } = {}
): Promise<number> {
  try {
    const db = getDb();
    const creds = await getTelegramCredentialsByOrg(organizationId);
    if (!creds || creds.status !== "connected") return 0;

    const profile = await db
      .select({ c: schema.agentProfile.notifyConfig })
      .from(schema.agentProfile)
      .where(agentCondition(organizationId))
      .limit(1)
      .then((r) => r[0]?.c ?? null);
    const cfg = parseNotifyConfig(profile)[event];
    if (!cfg.enabled) return 0;

    const userIds = new Set<string>(cfg.userIds);
    const teamIds = new Set<string>(cfg.teamIds);
    if (cfg.assigned) {
      if (who.userId) userIds.add(who.userId);
      else if (who.teamId) teamIds.add(who.teamId);
    }
    if (cfg.owner) {
      const owners = await db
        .select({ userId: schema.member.userId })
        .from(schema.member)
        .where(and(eq(schema.member.organizationId, organizationId), eq(schema.member.role, "owner")));
      for (const o of owners) userIds.add(o.userId);
    }
    if (teamIds.size > 0) {
      const members = await db
        .select({ userId: schema.teamMember.userId })
        .from(schema.teamMember)
        .innerJoin(schema.team, eq(schema.team.id, schema.teamMember.teamId))
        .where(and(eq(schema.team.organizationId, organizationId), inArray(schema.teamMember.teamId, [...teamIds])));
      for (const m of members) userIds.add(m.userId);
    }
    if (userIds.size === 0) return 0;

    const rows = await db
      .select({ telegramId: schema.agendaProfessional.telegramId })
      .from(schema.agendaProfessional)
      .where(
        and(
          eq(schema.agendaProfessional.organizationId, organizationId),
          inArray(schema.agendaProfessional.userId, [...userIds]),
          sql`${schema.agendaProfessional.telegramId} is not null`
        )
      );
    const chats = [...new Set(rows.map((r) => r.telegramId!.trim()).filter(Boolean))];
    let sent = 0;
    for (const chat of chats) {
      try {
        await sendTelegramMessage(creds.botToken, chat, text);
        sent++;
      } catch (err) {
        console.warn("[notificación] no se pudo avisar a un destinatario:", err);
      }
    }
    return sent;
  } catch (err) {
    console.warn("[notificación] aviso al equipo falló:", err);
    return 0;
  }
}
