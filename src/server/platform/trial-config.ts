import { eq } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { decryptSecret, encryptSecret } from "@/lib/crypto";
import { DEFAULT_TRIAL_CONFIG, cleanTrialConfig, type TrialConfig } from "@/lib/trial-config";

/**
 * Prueba de autoservicio de la INSTANCIA: cuántos días dura. Lo captura el súper-admin desde el administrador y se guarda en `platform_setting` (como la app de Meta).
 * Sin nada guardado: 7 días. (Antes también guardaba un tope de consumo; se quitó y lo viejo se ignora.)
 */

const KEY = "trial_config";
const TTL_MS = 10_000;

let cache: { at: number; value: TrialConfig } | null = null;

export async function getTrialConfig(): Promise<TrialConfig> {
  if (cache && Date.now() - cache.at < TTL_MS) return cache.value;
  let value = DEFAULT_TRIAL_CONFIG;
  try {
    const [row] = await getDb().select().from(schema.platformSetting).where(eq(schema.platformSetting.key, KEY)).limit(1);
    if (row) {
      value = cleanTrialConfig(JSON.parse(decryptSecret({ cipher: row.valueCipher, iv: row.valueIv, tag: row.valueTag })));
    }
  } catch (err) {
    console.error("[platform] no se pudo leer trial_config:", err);
  }
  cache = { at: Date.now(), value };
  return value;
}

export async function saveTrialConfig(input: unknown): Promise<TrialConfig> {
  const value = cleanTrialConfig(input);
  const enc = encryptSecret(JSON.stringify(value));
  await getDb()
    .insert(schema.platformSetting)
    .values({ key: KEY, valueCipher: enc.cipher, valueIv: enc.iv, valueTag: enc.tag })
    .onConflictDoUpdate({
      target: schema.platformSetting.key,
      set: { valueCipher: enc.cipher, valueIv: enc.iv, valueTag: enc.tag, updatedAt: new Date() },
    });
  cache = null;
  return value;
}
