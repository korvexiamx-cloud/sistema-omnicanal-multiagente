import { eq } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { decryptSecret, encryptSecret } from "@/lib/crypto";

/**
 * Ajustes de INSTANCIA genéricos (llave → texto) guardados cifrados en `platform_setting`.
 * Los usa el cobro en línea del operador (llave de Stripe, secreto del webhook, planes habilitados).
 * Un valor ilegible (otra `ENCRYPTION_KEY`) se trata como ausente, nunca lanza.
 */

export async function getPlatformValue(key: string): Promise<string | null> {
  const [row] = await getDb().select().from(schema.platformSetting).where(eq(schema.platformSetting.key, key)).limit(1);
  if (!row) return null;
  try {
    return decryptSecret({ cipher: row.valueCipher, iv: row.valueIv, tag: row.valueTag });
  } catch {
    return null;
  }
}

export async function setPlatformValue(key: string, value: string): Promise<void> {
  const enc = encryptSecret(value);
  await getDb()
    .insert(schema.platformSetting)
    .values({ key, valueCipher: enc.cipher, valueIv: enc.iv, valueTag: enc.tag })
    .onConflictDoUpdate({
      target: schema.platformSetting.key,
      set: { valueCipher: enc.cipher, valueIv: enc.iv, valueTag: enc.tag, updatedAt: new Date() },
    });
}

export async function deletePlatformValue(key: string): Promise<void> {
  await getDb().delete(schema.platformSetting).where(eq(schema.platformSetting.key, key));
}
