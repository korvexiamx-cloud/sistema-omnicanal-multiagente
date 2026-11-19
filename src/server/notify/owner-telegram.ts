import { and, eq, sql } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { getTelegramCredentialsByOrg } from "@/server/telegram/credentials";
import { sendTelegramMessage } from "@/server/telegram/client";

/**
 * Aviso por Telegram al dueño: solo si el negocio tiene su bot conectado y el
 * dueño guardó su ID de Telegram en su perfil de equipo. Mejor esfuerzo: un
 * fallo jamás bloquea la operación (el aviso principal es el contador en vivo
 * del CRM). Devuelve si salió.
 */
export async function notifyOwnerViaTelegram(
  organizationId: string,
  text: string
): Promise<boolean> {
  try {
    const creds = await getTelegramCredentialsByOrg(organizationId);
    if (!creds || creds.status !== "connected") return false;
    const owner = await getDb()
      .select({ telegramId: schema.agendaProfessional.telegramId })
      .from(schema.agendaProfessional)
      .innerJoin(
        schema.member,
        and(
          eq(schema.member.userId, schema.agendaProfessional.userId),
          eq(schema.member.organizationId, organizationId)
        )
      )
      .where(
        and(
          eq(schema.agendaProfessional.organizationId, organizationId),
          eq(schema.member.role, "owner"),
          sql`${schema.agendaProfessional.telegramId} is not null`
        )
      )
      .limit(1)
      .then((r) => r[0]);
    if (!owner?.telegramId) return false;
    await sendTelegramMessage(creds.botToken, owner.telegramId, text);
    return true;
  } catch (err) {
    console.warn("[notificación] no se pudo avisar por Telegram:", err);
    return false;
  }
}
