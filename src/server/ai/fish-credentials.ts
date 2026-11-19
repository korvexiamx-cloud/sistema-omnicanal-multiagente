import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { decryptSecret, encryptSecret } from "@/lib/crypto";
import { scoped } from "@/lib/db/tenant";

/**
 * API key de Fish Audio por organización; la cargal operador desde el administrador. Igual que la de IA y la de Stripe:
 * cifrada en reposo, entra y no vuelve a salir (solo los últimos 4). Quién pone la voz NO se elige en el CRM: con key de
 * Fish cargada el agente habla con Fish Audio; al quitarla vuelve a OpenAI.
 */
export async function getFishApiKeyByOrg(organizationId: string): Promise<string | null> {
  const rows = await getDb()
    .select()
    .from(schema.fishCredentials)
    .where(scoped(schema.fishCredentials.organizationId, organizationId))
    .limit(1);
  const row = rows[0];
  if (!row) return null;
  return decryptSecret({ cipher: row.apiKeyCipher, iv: row.apiKeyIv, tag: row.apiKeyTag });
}

export async function saveFishApiKey(organizationId: string, apiKey: string): Promise<void> {
  const enc = encryptSecret(apiKey.trim());
  await getDb()
    .insert(schema.fishCredentials)
    .values({
      id: newId("credentials"),
      organizationId,
      apiKeyCipher: enc.cipher,
      apiKeyIv: enc.iv,
      apiKeyTag: enc.tag,
    })
    .onConflictDoUpdate({
      target: [schema.fishCredentials.organizationId],
      set: { apiKeyCipher: enc.cipher, apiKeyIv: enc.iv, apiKeyTag: enc.tag, updatedAt: new Date() },
    });
  await setTtsProvider(organizationId, "fish");
}

export async function deleteFishApiKey(organizationId: string): Promise<void> {
  await getDb()
    .delete(schema.fishCredentials)
    .where(scoped(schema.fishCredentials.organizationId, organizationId));
  await setTtsProvider(organizationId, "openai");
}

/** Todos los agentes del negocio hablan con el mismo proveedor (la voz es del negocio, no del agente). */
async function setTtsProvider(organizationId: string, provider: "openai" | "fish"): Promise<void> {
  await getDb()
    .update(schema.agentProfile)
    .set({ ttsProvider: provider, updatedAt: new Date() })
    .where(scoped(schema.agentProfile.organizationId, organizationId));
}
