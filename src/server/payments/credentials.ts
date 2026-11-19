import { randomBytes } from "node:crypto";
import { eq } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { decryptSecret, encryptSecret } from "@/lib/crypto";
import { scoped } from "@/lib/db/tenant";

type StripeCredentials = {
  id: string;
  organizationId: string;
  secretKey: string;
  webhookSecret: string | null;
  webhookToken: string;
  autoSendStageId: string | null;
  status: "connected" | "reconnect_required";
};

type Row = typeof schema.stripeCredentials.$inferSelect;

function toCredentials(row: Row): StripeCredentials {
  return {
    id: row.id,
    organizationId: row.organizationId,
    secretKey: decryptSecret({
      cipher: row.secretKeyCipher,
      iv: row.secretKeyIv,
      tag: row.secretKeyTag,
    }),
    webhookSecret:
      row.webhookSecretCipher && row.webhookSecretIv && row.webhookSecretTag
        ? decryptSecret({
            cipher: row.webhookSecretCipher,
            iv: row.webhookSecretIv,
            tag: row.webhookSecretTag,
          })
        : null,
    webhookToken: row.webhookToken,
    autoSendStageId: row.autoSendStageId,
    status: row.status,
  };
}

export async function getStripeCredentialsByOrg(
  organizationId: string
): Promise<StripeCredentials | null> {
  const db = getDb();
  const rows = await db
    .select()
    .from(schema.stripeCredentials)
    .where(scoped(schema.stripeCredentials.organizationId, organizationId))
    .limit(1);
  return rows[0] ? toCredentials(rows[0]) : null;
}

/** Resuelve por el segmento secreto de la URL del webhook (enrutamiento). */
export async function getStripeCredentialsByWebhookToken(
  webhookToken: string
): Promise<StripeCredentials | null> {
  const db = getDb();
  const rows = await db
    .select()
    .from(schema.stripeCredentials)
    .where(eq(schema.stripeCredentials.webhookToken, webhookToken))
    .limit(1);
  return rows[0] ? toCredentials(rows[0]) : null;
}

export async function saveStripeCredentials(input: {
  organizationId: string;
  secretKey: string;
  webhookSecret?: string | null;
}): Promise<{ webhookToken: string }> {
  const db = getDb();
  const secretEnc = encryptSecret(input.secretKey);
  const webhookEnc = input.webhookSecret ? encryptSecret(input.webhookSecret) : null;

  const existing = await getStripeCredentialsByOrg(input.organizationId);
  // El token de webhook se genera UNA vez y se conserva: cambiarlo en cada
  // guardado rompería la URL que el dueño ya pegó en su dashboard de Stripe.
  const webhookToken = existing?.webhookToken ?? randomBytes(24).toString("hex");

  await db
    .insert(schema.stripeCredentials)
    .values({
      id: newId("credentials"),
      organizationId: input.organizationId,
      secretKeyCipher: secretEnc.cipher,
      secretKeyIv: secretEnc.iv,
      secretKeyTag: secretEnc.tag,
      webhookSecretCipher: webhookEnc?.cipher ?? null,
      webhookSecretIv: webhookEnc?.iv ?? null,
      webhookSecretTag: webhookEnc?.tag ?? null,
      webhookToken,
      status: "connected",
    })
    .onConflictDoUpdate({
      target: [schema.stripeCredentials.organizationId],
      set: {
        secretKeyCipher: secretEnc.cipher,
        secretKeyIv: secretEnc.iv,
        secretKeyTag: secretEnc.tag,
        // Solo se pisa el secreto del webhook cuando el dueño pega uno
        // nuevo; guardar de nuevo la key sin tocarlo no debe borrarlo.
        ...(webhookEnc
          ? {
              webhookSecretCipher: webhookEnc.cipher,
              webhookSecretIv: webhookEnc.iv,
              webhookSecretTag: webhookEnc.tag,
            }
          : {}),
        status: "connected",
        updatedAt: new Date(),
      },
    });

  return { webhookToken };
}

/**
 * Guarda solo el signing secret del webhook, sin tocar la secret key. Devuelve
 * false si la organización aún no conectó Stripe (no hay fila que actualizar).
 */
export async function saveStripeWebhookSecret(
  organizationId: string,
  webhookSecret: string
): Promise<boolean> {
  const enc = encryptSecret(webhookSecret);
  const db = getDb();
  const updated = await db
    .update(schema.stripeCredentials)
    .set({
      webhookSecretCipher: enc.cipher,
      webhookSecretIv: enc.iv,
      webhookSecretTag: enc.tag,
      updatedAt: new Date(),
    })
    .where(scoped(schema.stripeCredentials.organizationId, organizationId))
    .returning({ id: schema.stripeCredentials.id });
  return updated.length > 0;
}

/** Etapa que dispara el envío automático del link; `null` la apaga. */
export async function setAutoSendStage(
  organizationId: string,
  stageId: string | null
): Promise<void> {
  const db = getDb();
  await db
    .update(schema.stripeCredentials)
    .set({ autoSendStageId: stageId, updatedAt: new Date() })
    .where(scoped(schema.stripeCredentials.organizationId, organizationId));
}

export async function markStripeReconnectRequired(
  organizationId: string
): Promise<void> {
  const db = getDb();
  await db
    .update(schema.stripeCredentials)
    .set({ status: "reconnect_required", updatedAt: new Date() })
    .where(scoped(schema.stripeCredentials.organizationId, organizationId));
}

export function secretKeyLast4(secretKey: string): string {
  return secretKey.slice(-4);
}
