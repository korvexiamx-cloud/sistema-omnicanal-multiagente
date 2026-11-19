import { randomBytes } from "node:crypto";
import { eq } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { decryptSecret, encryptSecret } from "@/lib/crypto";
import { scoped } from "@/lib/db/tenant";

export type TelegramCredentials = {
  id: string;
  organizationId: string;
  botToken: string;
  botUsername: string | null;
  webhookToken: string;
  webhookSecret: string;
  status: "connected" | "reconnect_required";
};

type Row = typeof schema.telegramCredentials.$inferSelect;

function toCredentials(row: Row): TelegramCredentials {
  return {
    id: row.id,
    organizationId: row.organizationId,
    botToken: decryptSecret({
      cipher: row.botTokenCipher,
      iv: row.botTokenIv,
      tag: row.botTokenTag,
    }),
    botUsername: row.botUsername,
    webhookToken: row.webhookToken,
    webhookSecret: row.webhookSecret,
    status: row.status,
  };
}

export async function getTelegramCredentialsByOrg(
  organizationId: string
): Promise<TelegramCredentials | null> {
  const rows = await getDb()
    .select()
    .from(schema.telegramCredentials)
    .where(scoped(schema.telegramCredentials.organizationId, organizationId))
    .limit(1);
  return rows[0] ? toCredentials(rows[0]) : null;
}

/** Enrutado del webhook: el segmento secreto de la URL. */
export async function getTelegramCredentialsByWebhookToken(
  webhookToken: string
): Promise<TelegramCredentials | null> {
  const rows = await getDb()
    .select()
    .from(schema.telegramCredentials)
    .where(eq(schema.telegramCredentials.webhookToken, webhookToken))
    .limit(1);
  return rows[0] ? toCredentials(rows[0]) : null;
}

export async function saveTelegramCredentials(input: {
  organizationId: string;
  botToken: string;
  botUsername: string | null;
}): Promise<{ webhookToken: string; webhookSecret: string }> {
  const db = getDb();
  const enc = encryptSecret(input.botToken);
  const existing = await getTelegramCredentialsByOrg(input.organizationId);
  // Los dos secretos del webhook se generan UNA vez: cambiarlos en cada
  // guardado invalidaría el webhook ya registrado en Telegram hasta volver
  // a llamar setWebhook, y mientras tanto los mensajes se perderían.
  const webhookToken = existing?.webhookToken ?? randomBytes(24).toString("hex");
  const webhookSecret = existing?.webhookSecret ?? randomBytes(24).toString("hex");

  await db
    .insert(schema.telegramCredentials)
    .values({
      id: newId("credentials"),
      organizationId: input.organizationId,
      botTokenCipher: enc.cipher,
      botTokenIv: enc.iv,
      botTokenTag: enc.tag,
      botUsername: input.botUsername,
      webhookToken,
      webhookSecret,
      status: "connected",
    })
    .onConflictDoUpdate({
      target: [schema.telegramCredentials.organizationId],
      set: {
        botTokenCipher: enc.cipher,
        botTokenIv: enc.iv,
        botTokenTag: enc.tag,
        botUsername: input.botUsername,
        status: "connected",
        updatedAt: new Date(),
      },
    });

  return { webhookToken, webhookSecret };
}

export async function markTelegramReconnectRequired(
  organizationId: string
): Promise<void> {
  await getDb()
    .update(schema.telegramCredentials)
    .set({ status: "reconnect_required", updatedAt: new Date() })
    .where(scoped(schema.telegramCredentials.organizationId, organizationId));
}

export function botTokenLast4(botToken: string): string {
  return botToken.slice(-4);
}
