import { eq } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { decryptSecret, encryptSecret } from "@/lib/crypto";
import { getEnv } from "@/lib/env";

/**
 * Credenciales de la app de Meta de la INSTANCIA (Tech Provider).
 *
 * Se capturan desde /admin/meta (súper-admin) y se guardan cifradas en
 * `platform_setting`. Lo guardado gana; si un campo no está, se usan las
 * variables de entorno de siempre. Así una agencia que revendel operador solo
 * despliega la imagen y pega los datos de SU app en la página, sin tocar el
 * servidor.
 */

const KEY = "meta_app";

/** Lo que se guarda tal cual lo captura el súper-admin. */
type StoredMetaConfig = {
  /** App ID de la app de Meta (WhatsApp + Messenger). */
  appId?: string;
  /** App Secret de esa app: canje de códigos y firma del webhook. */
  appSecret?: string;
  /** Configuration ID del Embedded Signup de WhatsApp. */
  whatsappConfigId?: string;
  /** Configuration ID de Facebook Login for Business (Messenger). */
  facebookLoginConfigId?: string;
  /** Instagram API with Instagram Login: app propia. */
  instagramAppId?: string;
  instagramAppSecret?: string;
};

type MetaConfig = {
  whatsapp: { appId?: string; appSecret?: string; configId?: string };
  facebook: { appId?: string; appSecret?: string; loginConfigId?: string };
  instagram: { appId?: string; appSecret?: string };
  /** Secreto con el que se verifica x-hub-signature-256 en los webhooks. */
  webhookSecret?: string;
};

const STORED_KEYS: (keyof StoredMetaConfig)[] = [
  "appId",
  "appSecret",
  "whatsappConfigId",
  "facebookLoginConfigId",
  "instagramAppId",
  "instagramAppSecret",
];

const TTL_MS = 10_000;
let cache: { at: number; stored: StoredMetaConfig } | null = null;

function clean(input: Record<string, unknown>): StoredMetaConfig {
  const out: StoredMetaConfig = {};
  for (const k of STORED_KEYS) {
    const v = input[k];
    if (typeof v === "string" && v.trim()) out[k] = v.trim();
  }
  return out;
}

async function getStoredMetaConfig(): Promise<StoredMetaConfig> {
  if (cache && Date.now() - cache.at < TTL_MS) return cache.stored;
  const db = getDb();
  const rows = await db
    .select()
    .from(schema.platformSetting)
    .where(eq(schema.platformSetting.key, KEY))
    .limit(1);
  let stored: StoredMetaConfig = {};
  const row = rows[0];
  if (row) {
    try {
      stored = clean(
        JSON.parse(
          decryptSecret({ cipher: row.valueCipher, iv: row.valueIv, tag: row.valueTag })
        ) as Record<string, unknown>
      );
    } catch (err) {
      console.error("[platform] no se pudo leer meta_app:", err);
    }
  }
  cache = { at: Date.now(), stored };
  return stored;
}

/**
 * Guarda los campos recibidos. Un campo ausente o `undefined` se conserva; una
 * cadena vacía lo BORRA (vuelve al respaldo de variables de entorno).
 */
export async function saveStoredMetaConfig(
  patch: Partial<Record<keyof StoredMetaConfig, string>>
): Promise<void> {
  const current = await getStoredMetaConfig();
  const next: Record<string, unknown> = { ...current };
  for (const k of STORED_KEYS) {
    const v = patch[k];
    if (v === undefined) continue;
    if (v.trim() === "") delete next[k];
    else next[k] = v.trim();
  }
  const enc = encryptSecret(JSON.stringify(clean(next)));
  const db = getDb();
  await db
    .insert(schema.platformSetting)
    .values({ key: KEY, valueCipher: enc.cipher, valueIv: enc.iv, valueTag: enc.tag })
    .onConflictDoUpdate({
      target: schema.platformSetting.key,
      set: {
        valueCipher: enc.cipher,
        valueIv: enc.iv,
        valueTag: enc.tag,
        updatedAt: new Date(),
      },
    });
  cache = null;
}

/** Configuración efectiva: lo guardado en la página gana; el entorno es respaldo. */
export async function getMetaConfig(): Promise<MetaConfig> {
  const s = await getStoredMetaConfig();
  const env = getEnv();
  const appId = s.appId;
  const appSecret = s.appSecret;
  return {
    whatsapp: {
      appId: appId ?? env.WHATSAPP_APP_ID ?? env.FACEBOOK_APP_ID,
      appSecret:
        appSecret ??
        env.WHATSAPP_APP_SECRET ??
        env.META_APP_SECRET ??
        env.FACEBOOK_APP_SECRET,
      configId: s.whatsappConfigId ?? env.WHATSAPP_CONFIG_ID,
    },
    facebook: {
      appId: appId ?? env.FACEBOOK_APP_ID ?? env.WHATSAPP_APP_ID,
      appSecret:
        appSecret ??
        env.FACEBOOK_APP_SECRET ??
        env.META_APP_SECRET ??
        env.WHATSAPP_APP_SECRET,
      loginConfigId: s.facebookLoginConfigId ?? env.FACEBOOK_LOGIN_CONFIG_ID,
    },
    instagram: {
      appId: s.instagramAppId ?? env.INSTAGRAM_APP_ID,
      appSecret: s.instagramAppSecret ?? env.INSTAGRAM_APP_SECRET,
    },
    // El mismo respaldo que usa el login con Meta: antes una instancia con solo WHATSAPP_/FACEBOOK_APP_SECRET
    // conectaba por OAuth pero recibía los webhooks sin firma.
    webhookSecret: appSecret ?? env.META_APP_SECRET ?? env.WHATSAPP_APP_SECRET ?? env.FACEBOOK_APP_SECRET,
  };
}

/** Vista para la página de admin: nunca devuelve secretos, solo si existen. */
export async function getMetaConfigStatus() {
  const s = await getStoredMetaConfig();
  const eff = await getMetaConfig();
  return {
    values: {
      appId: s.appId ?? "",
      whatsappConfigId: s.whatsappConfigId ?? "",
      facebookLoginConfigId: s.facebookLoginConfigId ?? "",
      instagramAppId: s.instagramAppId ?? "",
    },
    secretsSet: {
      appSecret: Boolean(s.appSecret),
      instagramAppSecret: Boolean(s.instagramAppSecret),
    },
    effective: {
      whatsapp: Boolean(eff.whatsapp.appId && eff.whatsapp.appSecret && eff.whatsapp.configId),
      facebook: Boolean(eff.facebook.appId && eff.facebook.appSecret),
      instagram: Boolean(eff.instagram.appId && eff.instagram.appSecret),
      webhookSignature: Boolean(eff.webhookSecret),
    },
  };
}
