import { eq } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import {
  getStripeCredentialsByOrg,
  markStripeReconnectRequired,
} from "@/server/payments/credentials";
import {
  createPaymentLink,
  deactivatePaymentLink,
  listCheckoutSessionsForLink,
  StripeApiError,
} from "@/server/payments/stripe";

/**
 * Pagos multi-proveedor. Cada forma de cobrar (Stripe, Mercado Pago, PayPal) es un ADAPTADOR con el mismo contrato:
 * crear el link, desactivarlo y preguntar si ya se pagó. `links.ts` (crear + mandar + conciliar + cancelar) no sabe de
 * proveedores concretos: pide el adaptador por id. Agregar uno = un adaptador y su credencial; nada más cambia.
 *
 * OXXO y SPEI no son proveedores aparte: son métodos de Stripe (se activan en el panel de Stripe) y el link de Stripe
 * ya los ofrece; el pago diferido lo concilia el webhook `async_payment_succeeded`.
 */
import {
  isProviderId,
  PAYMENT_PROVIDERS,
  PROVIDER_LABEL,
  ProviderError,
  type CreateLinkInput,
  type PaymentProviderId,
  type ProviderAdapter,
  type ProviderLink,
} from "@/server/payments/provider-types";
import { mercadoPagoAdapter } from "@/server/payments/mercadopago";
import { paypalAdapter } from "@/server/payments/paypal";

export { isProviderId, PAYMENT_PROVIDERS, PROVIDER_LABEL, ProviderError };
export type { CreateLinkInput, PaymentProviderId, ProviderAdapter, ProviderLink };

const stripeAdapter: ProviderAdapter = {
  id: "stripe",
  async isConnected(organizationId) {
    return (await getStripeCredentialsByOrg(organizationId)) !== null;
  },
  async createLink(input) {
    const creds = await getStripeCredentialsByOrg(input.organizationId);
    if (!creds) throw new ProviderError("Stripe no está conectado");
    try {
      const created = await createPaymentLink(creds.secretKey, {
        amountCents: input.amountCents,
        currency: input.currency,
        description: input.description,
        leadId: input.leadId,
        organizationId: input.organizationId,
      });
      return { externalId: created.id, url: created.url };
    } catch (err) {
      const e = err as StripeApiError;
      if (e.isAuthError) {
        await markStripeReconnectRequired(input.organizationId);
        throw new ProviderError("La secret key de Stripe expiró o fue revocada", { reconnectRequired: true });
      }
      throw new ProviderError(e.message ?? "Stripe no pudo crear el link");
    }
  },
  async deactivate(organizationId, externalId) {
    const creds = await getStripeCredentialsByOrg(organizationId);
    if (!creds) return; // sin conexión no hay nada que desactivar
    try {
      await deactivatePaymentLink(creds.secretKey, externalId);
    } catch (err) {
      // 404: ese link no existe para esta cuenta/modo (se creó con otra clave): nada que desactivar.
      if ((err as StripeApiError).status === 404) return;
      throw new ProviderError((err as Error).message ?? "Stripe no pudo desactivar el link");
    }
  },
  async isPaid(organizationId, externalId) {
    const creds = await getStripeCredentialsByOrg(organizationId);
    if (!creds) return false;
    const sessions = await listCheckoutSessionsForLink(creds.secretKey, externalId);
    return sessions.some((s) => s.payment_status === "paid");
  },
};

const ADAPTERS: Partial<Record<PaymentProviderId, ProviderAdapter>> = {
  stripe: stripeAdapter,
  mercadopago: mercadoPagoAdapter,
  paypal: paypalAdapter,
};

export function getAdapter(id: PaymentProviderId): ProviderAdapter | null {
  return ADAPTERS[id] ?? null;
}

/** Los proveedores que esta organización ya conectó, en el orden de `PAYMENT_PROVIDERS`. */
export async function connectedProviders(organizationId: string): Promise<PaymentProviderId[]> {
  const out: PaymentProviderId[] = [];
  for (const id of PAYMENT_PROVIDERS) {
    const adapter = getAdapter(id);
    if (adapter && (await adapter.isConnected(organizationId))) out.push(id);
  }
  return out;
}

/** Elige con qué cobrar: la preferencia del negocio si está conectada; si no, el primero conectado. */
export function pickProvider(
  connected: readonly PaymentProviderId[],
  preferred: PaymentProviderId | null
): PaymentProviderId | null {
  if (preferred && connected.includes(preferred)) return preferred;
  return connected[0] ?? null;
}

export async function getPreferredProvider(organizationId: string): Promise<PaymentProviderId | null> {
  const rows = await getDb()
    .select({ p: schema.organization.paymentProvider })
    .from(schema.organization)
    .where(eq(schema.organization.id, organizationId))
    .limit(1);
  const p = rows[0]?.p ?? null;
  return isProviderId(p) ? p : null;
}

export async function setPreferredProvider(organizationId: string, provider: PaymentProviderId | null): Promise<void> {
  await getDb()
    .update(schema.organization)
    .set({ paymentProvider: provider })
    .where(eq(schema.organization.id, organizationId));
}

export async function resolveProvider(organizationId: string): Promise<PaymentProviderId | null> {
  const [connected, preferred] = await Promise.all([
    connectedProviders(organizationId),
    getPreferredProvider(organizationId),
  ]);
  return pickProvider(connected, preferred);
}

