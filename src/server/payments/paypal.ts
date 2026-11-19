import { randomBytes } from "node:crypto";
import { eq } from "drizzle-orm";
import { getEnv } from "@/lib/env";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { decryptSecret, encryptSecret } from "@/lib/crypto";
import { scoped } from "@/lib/db/tenant";
import {
  buildOrderBody,
  isCompletedOrderFor,
  pickApproveUrl,
  ppBaseUrl,
  type PaypalMode,
  type PpEvent,
  type PpOrder,
} from "@/lib/paypal";
import { ProviderError, type ProviderAdapter } from "@/server/payments/provider-types";

class PaypalApiError extends Error {
  status: number;
  /** Código de PayPal (p. ej. ORDER_ALREADY_CAPTURED) cuando viene. */
  issue: string | null;
  constructor(message: string, status: number, issue: string | null = null) {
    super(message);
    this.name = "PaypalApiError";
    this.status = status;
    this.issue = issue;
  }
  get isAuthError() {
    return this.status === 401;
  }
}

type Json = Record<string, unknown>;

async function ppRequest<T>(
  mode: PaypalMode,
  path: string,
  init: { method?: "GET" | "POST"; headers?: Record<string, string>; body?: string }
): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${ppBaseUrl(mode)}${path}`, { method: init.method ?? "GET", headers: init.headers, body: init.body, signal: AbortSignal.timeout(20_000) });
  } catch {
    throw new PaypalApiError("No se pudo contactar PayPal", 0);
  }
  const text = await res.text();
  let json: unknown = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    // respuesta no-JSON
  }
  if (!res.ok) {
    const j = json as { message?: string; error_description?: string; details?: { issue?: string }[] } | null;
    throw new PaypalApiError(
      j?.message ?? j?.error_description ?? `PayPal respondió ${res.status}`,
      res.status,
      j?.details?.[0]?.issue ?? null
    );
  }
  return json as T;
}

/* Token de acceso: dura horas, así que se reutiliza (por cliente) hasta un minuto antes de vencer. */
const tokenCache = new Map<string, { token: string; expiresAt: number }>();

async function accessToken(mode: PaypalMode, clientId: string, clientSecret: string): Promise<string> {
  const key = `${mode}:${clientId}`;
  const hit = tokenCache.get(key);
  if (hit && hit.expiresAt > Date.now() + 60_000) return hit.token;
  const basic = Buffer.from(`${clientId}:${clientSecret}`).toString("base64");
  const r = await ppRequest<{ access_token: string; expires_in: number }>(mode, "/v1/oauth2/token", {
    method: "POST",
    headers: { Authorization: `Basic ${basic}`, "Content-Type": "application/x-www-form-urlencoded" },
    body: "grant_type=client_credentials",
  });
  tokenCache.set(key, { token: r.access_token, expiresAt: Date.now() + r.expires_in * 1000 });
  return r.access_token;
}

/** «Probar»: las credenciales sirven si PayPal entrega un token. */
export async function testPaypalConnection(mode: PaypalMode, clientId: string, clientSecret: string): Promise<void> {
  tokenCache.delete(`${mode}:${clientId}`);
  await accessToken(mode, clientId, clientSecret);
}

/* ------------------------- credenciales ------------------------- */

type PaypalCredentials = {
  organizationId: string;
  clientId: string;
  clientSecret: string;
  mode: PaypalMode;
  webhookId: string | null;
  webhookToken: string;
  status: "connected" | "reconnect_required";
};

type Row = typeof schema.paypalCredentials.$inferSelect;

function toCredentials(row: Row): PaypalCredentials {
  return {
    organizationId: row.organizationId,
    clientId: row.clientId,
    clientSecret: decryptSecret({ cipher: row.clientSecretCipher, iv: row.clientSecretIv, tag: row.clientSecretTag }),
    mode: row.mode,
    webhookId: row.webhookId,
    webhookToken: row.webhookToken,
    status: row.status,
  };
}

export async function getPaypalCredentialsByOrg(organizationId: string): Promise<PaypalCredentials | null> {
  const rows = await getDb()
    .select()
    .from(schema.paypalCredentials)
    .where(scoped(schema.paypalCredentials.organizationId, organizationId))
    .limit(1);
  return rows[0] ? toCredentials(rows[0]) : null;
}

export async function getPaypalCredentialsByWebhookToken(webhookToken: string): Promise<PaypalCredentials | null> {
  const rows = await getDb()
    .select()
    .from(schema.paypalCredentials)
    .where(eq(schema.paypalCredentials.webhookToken, webhookToken))
    .limit(1);
  return rows[0] ? toCredentials(rows[0]) : null;
}

export async function savePaypalCredentials(input: {
  organizationId: string;
  clientId?: string;
  clientSecret?: string;
  mode?: PaypalMode;
  webhookId?: string;
}): Promise<{ webhookToken: string } | null> {
  const db = getDb();
  const existing = await getPaypalCredentialsByOrg(input.organizationId);
  if (!existing && !(input.clientId && input.clientSecret)) return null;
  const webhookToken = existing?.webhookToken ?? randomBytes(24).toString("hex");
  const secretEnc = input.clientSecret ? encryptSecret(input.clientSecret) : null;

  if (!existing) {
    await db.insert(schema.paypalCredentials).values({
      id: newId("credentials"),
      organizationId: input.organizationId,
      clientId: input.clientId!,
      clientSecretCipher: secretEnc!.cipher,
      clientSecretIv: secretEnc!.iv,
      clientSecretTag: secretEnc!.tag,
      mode: input.mode ?? "live",
      webhookId: input.webhookId ?? null,
      webhookToken,
      status: "connected",
    });
  } else {
    await db
      .update(schema.paypalCredentials)
      .set({
        ...(input.clientId ? { clientId: input.clientId } : {}),
        ...(secretEnc
          ? { clientSecretCipher: secretEnc.cipher, clientSecretIv: secretEnc.iv, clientSecretTag: secretEnc.tag, status: "connected" as const }
          : {}),
        ...(input.mode ? { mode: input.mode } : {}),
        ...(input.webhookId ? { webhookId: input.webhookId } : {}),
        updatedAt: new Date(),
      })
      .where(scoped(schema.paypalCredentials.organizationId, input.organizationId));
  }
  return { webhookToken };
}

export async function deletePaypalCredentials(organizationId: string): Promise<void> {
  await getDb().delete(schema.paypalCredentials).where(scoped(schema.paypalCredentials.organizationId, organizationId));
}

async function markReconnectRequired(organizationId: string): Promise<void> {
  await getDb()
    .update(schema.paypalCredentials)
    .set({ status: "reconnect_required", updatedAt: new Date() })
    .where(scoped(schema.paypalCredentials.organizationId, organizationId));
}

export function paypalWebhookUrl(webhookToken: string): string {
  return `${getEnv().APP_BASE_URL}/api/webhooks/paypal/${webhookToken}`;
}

/** Adonde regresa el cliente tras pagar: captura la orden y le muestra una página de gracias. */
function paypalReturnUrl(webhookToken: string): string {
  return `${getEnv().APP_BASE_URL}/api/webhooks/paypal/${webhookToken}/return`;
}

/* ------------------------- órdenes ------------------------- */

async function authHeaders(creds: PaypalCredentials): Promise<Record<string, string>> {
  return {
    Authorization: `Bearer ${await accessToken(creds.mode, creds.clientId, creds.clientSecret)}`,
    "Content-Type": "application/json",
  };
}

export async function getOrder(creds: PaypalCredentials, orderId: string): Promise<PpOrder> {
  return ppRequest<PpOrder>(creds.mode, `/v2/checkout/orders/${encodeURIComponent(orderId)}`, {
    headers: await authHeaders(creds),
  });
}

/**
 * Captura una orden aprobada (es lo que realmente cobra). Idempotente: si ya estaba capturada PayPal contesta
 * `ORDER_ALREADY_CAPTURED` y se toma como éxito. La `PayPal-Request-Id` evita doble captura ante un reintento.
 */
export async function captureOrder(creds: PaypalCredentials, orderId: string): Promise<PpOrder> {
  try {
    return await ppRequest<PpOrder>(creds.mode, `/v2/checkout/orders/${encodeURIComponent(orderId)}/capture`, {
      method: "POST",
      headers: { ...(await authHeaders(creds)), "PayPal-Request-Id": `capture-${orderId}` },
      body: "{}",
    });
  } catch (err) {
    if (err instanceof PaypalApiError && err.issue === "ORDER_ALREADY_CAPTURED") return getOrder(creds, orderId);
    throw err;
  }
}

/** Verifica la firma de un evento con la API de PayPal (necesita el ID del webhook que registró el negocio). */
export async function verifyWebhook(
  creds: PaypalCredentials,
  headers: Headers,
  event: PpEvent
): Promise<boolean> {
  if (!creds.webhookId) return false;
  const h = (n: string) => headers.get(n);
  const algo = h("paypal-auth-algo");
  const certUrl = h("paypal-cert-url");
  const id = h("paypal-transmission-id");
  const sig = h("paypal-transmission-sig");
  const time = h("paypal-transmission-time");
  if (!algo || !certUrl || !id || !sig || !time) return false;
  // El certificado debe ser de PayPal: nunca se confía en una URL arbitraria.
  try {
    const host = new URL(certUrl).hostname;
    if (!/(^|\.)paypal\.com$/.test(host)) return false;
  } catch {
    return false;
  }
  try {
    const r = await ppRequest<{ verification_status?: string }>(creds.mode, "/v1/notifications/verify-webhook-signature", {
      method: "POST",
      headers: await authHeaders(creds),
      body: JSON.stringify({
        auth_algo: algo,
        cert_url: certUrl,
        transmission_id: id,
        transmission_sig: sig,
        transmission_time: time,
        webhook_id: creds.webhookId,
        webhook_event: event as Json,
      }),
    });
    return r.verification_status === "SUCCESS";
  } catch {
    return false;
  }
}

async function loadLinkByExternalId(organizationId: string, externalId: string) {
  return getDb()
    .select({
      id: schema.paymentLink.id,
      externalId: schema.paymentLink.stripePaymentLinkId,
      amountCents: schema.paymentLink.amountCents,
      currency: schema.paymentLink.currency,
      status: schema.paymentLink.status,
    })
    .from(schema.paymentLink)
    .where(scoped(schema.paymentLink.organizationId, organizationId, eq(schema.paymentLink.stripePaymentLinkId, externalId)))
    .limit(1)
    .then((r) => r[0] ?? null);
}

export { loadLinkByExternalId as loadPaypalLinkByOrder };

/* ------------------------- adaptador ------------------------- */

export const paypalAdapter: ProviderAdapter = {
  id: "paypal",
  async isConnected(organizationId) {
    return (await getPaypalCredentialsByOrg(organizationId)) !== null;
  },
  async createLink(input) {
    const creds = await getPaypalCredentialsByOrg(input.organizationId);
    if (!creds) throw new ProviderError("PayPal no está conectado");
    try {
      const headers = { ...(await authHeaders(creds)), "PayPal-Request-Id": input.paymentLinkId };
      const order = await ppRequest<{ id?: string; links?: { rel?: string; href?: string }[] }>(
        creds.mode,
        "/v2/checkout/orders",
        {
          method: "POST",
          headers,
          body: JSON.stringify(
            buildOrderBody({
              paymentLinkId: input.paymentLinkId,
              amountCents: input.amountCents,
              currency: input.currency,
              description: input.description,
              returnUrl: paypalReturnUrl(creds.webhookToken),
              cancelUrl: getEnv().APP_BASE_URL,
            })
          ),
        }
      );
      const url = pickApproveUrl(order.links);
      if (!order.id || !url) throw new ProviderError("PayPal no devolvió el link de pago");
      return { externalId: order.id, url };
    } catch (err) {
      if (err instanceof ProviderError) throw err;
      const e = err as PaypalApiError;
      if (e.isAuthError) {
        await markReconnectRequired(input.organizationId);
        throw new ProviderError("Las credenciales de PayPal expiraron o fueron revocadas", { reconnectRequired: true });
      }
      throw new ProviderError(e.message ?? "PayPal no pudo crear el link");
    }
  },
  async deactivate() {
    // PayPal no permite anular una orden: una sin aprobar expira sola. El CRM la marca cancelada y, aunque el cliente la
    // abra después, el webhook NO la captura mientras el cobro esté cancelado (ver el webhook).
  },
  async isPaid(organizationId, externalId) {
    const creds = await getPaypalCredentialsByOrg(organizationId);
    if (!creds) return false;
    const link = await loadLinkByExternalId(organizationId, externalId);
    if (!link) return false;
    let order = await getOrder(creds, externalId);
    // Aprobada pero sin capturar (el cliente pagó y el webhook aún no llegó): se captura aquí.
    if (order.status === "APPROVED" && link.status === "created") order = await captureOrder(creds, externalId);
    return isCompletedOrderFor(order, link);
  },
};
