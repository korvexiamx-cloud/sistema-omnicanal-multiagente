import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";

import { decryptSecret, encryptSecret } from "@/lib/crypto";
import { scoped } from "@/lib/db/tenant";

/**
 * Key de audio por organización (Ajustes → IA → Notas de voz). Igual que la de
 * IA y la de Stripe: cifrada en reposo, entra y no vuelve a salir (solo los
 * últimos 4).
 */
export async function getAudioApiKeyByOrg(organizationId: string): Promise<string | null> {
  const db = getDb();
  const rows = await db
    .select()
    .from(schema.audioCredentials)
    .where(scoped(schema.audioCredentials.organizationId, organizationId))
    .limit(1);
  const row = rows[0];
  if (!row) return null;
  return decryptSecret({ cipher: row.apiKeyCipher, iv: row.apiKeyIv, tag: row.apiKeyTag });
}

/** Guarda (o reemplaza) la key de audio PROPIA del negocio, cifrada. */
export async function saveAudioApiKey(organizationId: string, apiKey: string): Promise<void> {
  const enc = encryptSecret(apiKey.trim());
  await getDb()
    .insert(schema.audioCredentials)
    .values({ id: newId("credentials"), organizationId, apiKeyCipher: enc.cipher, apiKeyIv: enc.iv, apiKeyTag: enc.tag })
    .onConflictDoUpdate({
      target: [schema.audioCredentials.organizationId],
      set: { apiKeyCipher: enc.cipher, apiKeyIv: enc.iv, apiKeyTag: enc.tag, updatedAt: new Date() },
    });
}

export async function deleteAudioApiKey(organizationId: string): Promise<void> {
  await getDb()
    .delete(schema.audioCredentials)
    .where(scoped(schema.audioCredentials.organizationId, organizationId));
}
