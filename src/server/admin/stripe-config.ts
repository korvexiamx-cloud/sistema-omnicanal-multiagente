import { deletePlatformValue, getPlatformValue, setPlatformValue } from "@/server/platform/settings";

/**
 * Configuración del cobro en línea del operador con Stripe: la llave secreta y el secreto del webhook viven CIFRADOS
 * en `platform_setting` (AES-256-GCM con `ENCRYPTION_KEY`); nunca salen del servidor ni se muestran completos.
 */

const K_SECRET = "stripe_secret";
const K_WEBHOOK = "stripe_webhook";
const K_PLANS = "stripe_plan_ids";
const clientKey = (orgId: string) => `stripe_client_plans:${orgId}`;

export const isStripeKey = (k: string): boolean => /^(sk|rk)_(live|test)_[A-Za-z0-9]{16,}$/.test(k);
export const isWebhookSecret = (s: string): boolean => /^whsec_[A-Za-z0-9]{16,}$/.test(s);

export const getStripeKey = (): Promise<string | null> => getPlatformValue(K_SECRET);
export const getWebhookSecret = (): Promise<string | null> => getPlatformValue(K_WEBHOOK);

export type StripeConfig = {
  connected: boolean;
  mode: "live" | "test" | null;
  keyHint: string | null;
  webhookReady: boolean;
  planIds: string[];
};

/** Lista de ids guardada como JSON; cualquier otra cosa es «sin lista». */
export function parseIdList(raw: string | null): string[] | null {
  if (raw === null) return null;
  try {
    const v = JSON.parse(raw);
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : null;
  } catch {
    return null;
  }
}

export async function stripeConfig(): Promise<StripeConfig> {
  const [key, webhook, plans] = await Promise.all([getStripeKey(), getWebhookSecret(), getPlatformValue(K_PLANS)]);
  return {
    connected: !!key,
    mode: key ? (key.includes("_live_") ? "live" : "test") : null,
    keyHint: key ? `${key.slice(0, 7)}…${key.slice(-4)}` : null,
    webhookReady: !!webhook,
    planIds: parseIdList(plans) ?? [],
  };
}

export const saveStripeKey = (key: string): Promise<void> => setPlatformValue(K_SECRET, key);
export const saveWebhookSecret = (s: string): Promise<void> => setPlatformValue(K_WEBHOOK, s);
export const saveEnabledPlans = (ids: string[]): Promise<void> => setPlatformValue(K_PLANS, JSON.stringify(ids));

/** Planes propios de un cliente. null = no tiene: ve los generales. [] = no ve ninguno. */
export async function clientPlanIds(orgId: string): Promise<string[] | null> {
  return parseIdList(await getPlatformValue(clientKey(orgId)));
}
export const saveClientPlans = (orgId: string, ids: string[]): Promise<void> => setPlatformValue(clientKey(orgId), JSON.stringify(ids));
export const clearClientPlans = (orgId: string): Promise<void> => deletePlatformValue(clientKey(orgId));

export async function disconnectStripe(): Promise<void> {
  await deletePlatformValue(K_SECRET);
  await deletePlatformValue(K_WEBHOOK);
}
