import { randomBytes } from "node:crypto";
import { eq } from "drizzle-orm";
import { getEnv } from "@/lib/env";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { decryptSecret, encryptSecret } from "@/lib/crypto";
import { scoped } from "@/lib/db/tenant";
import { buildPreferenceBody, isApprovedPaymentFor, pickInitPoint, type MpPayment } from "@/lib/mercadopago";
import { ProviderError, type ProviderAdapter } from "@/server/payments/provider-types";

const MP_API = "https://api.mercadopago.com";

class MercadoPagoApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = "MercadoPagoApiError";
    this.status = status;
  }
  get isAuthError() {
    return this.status === 401 || this.status === 403;
  }
}

async function mpFetch<T>(
  accessToken: string,
  path: string,
  opts: { method?: "GET" | "POST" | "PUT"; json?: unknown } = {}
): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${MP_API}${path}`, {
      method: opts.method ?? "GET",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        ...(opts.json !== undefined ? { "Content-Type": "application/json" } : {}),
      },
      body: opts.json !== undefined ? JSON.stringify(opts.json) : undefined,
      signal: AbortSignal.timeout(20_000),
    });
  } catch {
    throw new MercadoPagoApiError("No se pudo contactar Mercado Pago", 0);
  }
  const text = await res.text();
  let json: unknown = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    // respuesta no-JSON
  }
  if (!res.ok) {
    const msg = (json as { message?: string } | null)?.message;
    throw new MercadoPagoApiError(msg ?? `Mercado Pago respondió ${res.status}`, res.status);
  }
  return json as T;
}

/** «Probar»: el token sirve si Mercado Pago contesta quién es. */
export async function testMercadoPagoConnection(accessToken: string): Promise<void> {
  await mpFetch(accessToken, "/users/me");
}

export async function getMpPayment(accessToken: string, paymentId: string): Promise<MpPayment> {
  return mpFetch<MpPayment>(accessToken, `/v1/payments/${encodeURIComponent(paymentId)}`);
}

/* ------------------------- credenciales ------------------------- */

type MercadoPagoCredentials = {
  organizationId: string;
  accessToken: string;
  webhookSecret: string | null;
  webhookToken: string;
  status: "connected" | "reconnect_required";
};

type Row = typeof schema.mercadopagoCredentials.$inferSelect;

function toCredentials(row: Row): MercadoPagoCredentials {
  return {
    organizationId: row.organizationId,
    accessToken: decryptSecret({ cipher: row.accessTokenCipher, iv: row.accessTokenIv, tag: row.accessTokenTag }),
    webhookSecret:
      row.webhookSecretCipher && row.webhookSecretIv && row.webhookSecretTag
        ? decryptSecret({ cipher: row.webhookSecretCipher, iv: row.webhookSecretIv, tag: row.webhookSecretTag })
        : null,
    webhookToken: row.webhookToken,
    status: row.status,
  };
}

export async function getMercadoPagoCredentialsByOrg(organizationId: string): Promise<MercadoPagoCredentials | null> {
  const rows = await getDb()
    .select()
    .from(schema.mercadopagoCredentials)
    .where(scoped(schema.mercadopagoCredentials.organizationId, organizationId))
    .limit(1);
  return rows[0] ? toCredentials(rows[0]) : null;
}

export async function getMercadoPagoCredentialsByWebhookToken(
  webhookToken: string
): Promise<MercadoPagoCredentials | null> {
  const rows = await getDb()
    .select()
    .from(schema.mercadopagoCredentials)
    .where(eq(schema.mercadopagoCredentials.webhookToken, webhookToken))
    .limit(1);
  return rows[0] ? toCredentials(rows[0]) : null;
}

export async function saveMercadoPagoCredentials(input: {
  organizationId: string;
  accessToken?: string;
  webhookSecret?: string;
}): Promise<{ webhookToken: string } | null> {
  const db = getDb();
  const existing = await getMercadoPagoCredentialsByOrg(input.organizationId);
  if (!existing && !input.accessToken) return null;

  // El token de la URL del webhook se genera UNA vez: cambiarlo rompería la URL ya registrada en Mercado Pago.
  const webhookToken = existing?.webhookToken ?? randomBytes(24).toString("hex");
  const tokenEnc = input.accessToken ? encryptSecret(input.accessToken) : null;
  const secretEnc = input.webhookSecret ? encryptSecret(input.webhookSecret) : null;

  if (!existing) {
    await db.insert(schema.mercadopagoCredentials).values({
      id: newId("credentials"),
      organizationId: input.organizationId,
      accessTokenCipher: tokenEnc!.cipher,
      accessTokenIv: tokenEnc!.iv,
      accessTokenTag: tokenEnc!.tag,
      webhookSecretCipher: secretEnc?.cipher ?? null,
      webhookSecretIv: secretEnc?.iv ?? null,
      webhookSecretTag: secretEnc?.tag ?? null,
      webhookToken,
      status: "connected",
    });
  } else {
    await db
      .update(schema.mercadopagoCredentials)
      .set({
        ...(tokenEnc
          ? { accessTokenCipher: tokenEnc.cipher, accessTokenIv: tokenEnc.iv, accessTokenTag: tokenEnc.tag, status: "connected" as const }
          : {}),
        ...(secretEnc
          ? { webhookSecretCipher: secretEnc.cipher, webhookSecretIv: secretEnc.iv, webhookSecretTag: secretEnc.tag }
          : {}),
        updatedAt: new Date(),
      })
      .where(scoped(schema.mercadopagoCredentials.organizationId, input.organizationId));
  }
  return { webhookToken };
}

export async function deleteMercadoPagoCredentials(organizationId: string): Promise<void> {
  await getDb()
    .delete(schema.mercadopagoCredentials)
    .where(scoped(schema.mercadopagoCredentials.organizationId, organizationId));
}

async function markReconnectRequired(organizationId: string): Promise<void> {
  await getDb()
    .update(schema.mercadopagoCredentials)
    .set({ status: "reconnect_required", updatedAt: new Date() })
    .where(scoped(schema.mercadopagoCredentials.organizationId, organizationId));
}

export function mercadoPagoWebhookUrl(webhookToken: string): string {
  return `${getEnv().APP_BASE_URL}/api/webhooks/mercadopago/${webhookToken}`;
}

/* ------------------------- adaptador ------------------------- */

export const mercadoPagoAdapter: ProviderAdapter = {
  id: "mercadopago",
  async isConnected(organizationId) {
    return (await getMercadoPagoCredentialsByOrg(organizationId)) !== null;
  },
  async createLink(input) {
    const creds = await getMercadoPagoCredentialsByOrg(input.organizationId);
    if (!creds) throw new ProviderError("Mercado Pago no está conectado");
    try {
      const pref = await mpFetch<{ id: string; init_point?: string; sandbox_init_point?: string }>(
        creds.accessToken,
        "/checkout/preferences",
        {
          method: "POST",
          json: buildPreferenceBody({
            paymentLinkId: input.paymentLinkId,
            leadId: input.leadId,
            organizationId: input.organizationId,
            amountCents: input.amountCents,
            currency: input.currency,
            description: input.description,
            notificationUrl: mercadoPagoWebhookUrl(creds.webhookToken),
          }),
        }
      );
      const url = pickInitPoint(pref, creds.accessToken);
      if (!pref.id || !url) throw new ProviderError("Mercado Pago no devolvió el link de pago");
      return { externalId: pref.id, url };
    } catch (err) {
      if (err instanceof ProviderError) throw err;
      const e = err as MercadoPagoApiError;
      if (e.isAuthError) {
        await markReconnectRequired(input.organizationId);
        throw new ProviderError("El access token de Mercado Pago expiró o fue revocado", { reconnectRequired: true });
      }
      throw new ProviderError(e.message ?? "Mercado Pago no pudo crear el link");
    }
  },
  async deactivate(organizationId, externalId) {
    const creds = await getMercadoPagoCredentialsByOrg(organizationId);
    if (!creds) return;
    try {
      // Una preferencia no se borra: se vence. Con una fecha de expiración ya pasada el link deja de cobrar.
      const now = new Date().toISOString().replace("Z", "-00:00");
      await mpFetch(creds.accessToken, `/checkout/preferences/${encodeURIComponent(externalId)}`, {
        method: "PUT",
        json: { expires: true, expiration_date_from: "2020-01-01T00:00:00.000-00:00", expiration_date_to: now },
      });
    } catch (err) {
      if ((err as MercadoPagoApiError).status === 404) return;
      throw new ProviderError((err as Error).message ?? "Mercado Pago no pudo desactivar el link");
    }
  },
  async isPaid(organizationId, externalId) {
    const creds = await getMercadoPagoCredentialsByOrg(organizationId);
    if (!creds) return false;
    const link = await getDb()
      .select({ id: schema.paymentLink.id, amountCents: schema.paymentLink.amountCents, currency: schema.paymentLink.currency })
      .from(schema.paymentLink)
      .where(scoped(schema.paymentLink.organizationId, organizationId, eq(schema.paymentLink.stripePaymentLinkId, externalId)))
      .limit(1)
      .then((r) => r[0]);
    if (!link) return false;
    const found = await mpFetch<{ results?: MpPayment[] }>(
      creds.accessToken,
      `/v1/payments/search?external_reference=${encodeURIComponent(link.id)}&sort=date_created&criteria=desc&limit=10`
    );
    return (found.results ?? []).some((p) => isApprovedPaymentFor(p, link));
  },
};
