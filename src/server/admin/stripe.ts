import { eq } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { getEnv } from "@/lib/env";
import { getOperator } from "@/lib/operator";
import { withIvaCents } from "@/lib/iva";
import { usageInvoiceLine } from "@/lib/usage-invoice";
import { verifyStripeSignature } from "@/lib/stripe-signature";
import type { BillingCycle } from "@/lib/billing-cycle";
import { commitUsageCharge, getUsageCharge } from "@/server/ai/usage-charge";
import { listClientOrganizations, type BillingPlan } from "@/server/admin/clients";
import { listOperatorPlans } from "@/server/admin/operator-plans";
import { applyPayment } from "@/server/admin/apply-payment";
import { clientPlanIds, getStripeKey, getWebhookSecret, stripeConfig } from "@/server/admin/stripe-config";

/**
 * Cobro en línea del operador a sus clientes con Stripe (REST directo, sin SDK). La llave vive cifrada en
 * `platform_setting`. Ya no hay un panel aparte al que pedirle el link: el CRM lo genera él mismo.
 * Es un conector OPCIONAL: sin llave de Stripe, «Mi plan» simplemente no muestra pagos y nada más cambia.
 */

const API = "https://api.stripe.com/v1";

type StripeResult<T> = { ok: true; data: T } | { ok: false; status: number; error: string };

async function stripe<T>(
  path: string,
  init?: { method?: "GET" | "POST"; form?: URLSearchParams; key?: string; idempotencyKey?: string }
): Promise<StripeResult<T>> {
  const key = init?.key ?? (await getStripeKey());
  if (!key) return { ok: false, status: 0, error: "Stripe no está conectado" };
  try {
    const res = await fetch(`${API}${path}`, {
      method: init?.method ?? "GET",
      cache: "no-store",
      signal: AbortSignal.timeout(20_000),
      headers: {
        authorization: `Bearer ${key}`,
        ...(init?.form ? { "content-type": "application/x-www-form-urlencoded" } : {}),
        ...(init?.idempotencyKey ? { "idempotency-key": init.idempotencyKey } : {}),
      },
      body: init?.form,
    });
    const body = (await res.json().catch(() => null)) as (T & { error?: { message?: string } }) | null;
    if (!res.ok) return { ok: false, status: res.status, error: body?.error?.message ?? `Stripe respondió ${res.status}` };
    return { ok: true, data: body as T };
  } catch {
    return { ok: false, status: 0, error: "No se pudo conectar con Stripe" };
  }
}

/** Comprueba que Stripe acepte la llave antes de guardarla. null = válida. */
export async function verifyStripeKey(key: string): Promise<string | null> {
  const r = await stripe<{ id: string }>("/account", { key });
  if (r.ok) return null;
  // Las llaves restringidas pueden no leer la cuenta (403): la llave existe, solo falta ese permiso.
  if (r.status === 401) return "Stripe rechazó esa llave. Revisa que esté completa y vigente.";
  if (r.status === 0) return r.error;
  return null;
}

/** Solo estos ciclos se cobran como suscripción automática en Stripe. */
export const stripeInterval = (c: BillingCycle | null): "month" | "year" | null => (c === "mensual" ? "month" : c === "anual" ? "year" : null);

/** Stripe no cobra menos de 10 pesos por línea. */
export const isSellable = (p: Pick<BillingPlan, "priceCents">): boolean => p.priceCents >= 1000;

/**
 * Planes que el dueño eligió mostrar (y que Stripe puede cobrar). Con organizationId se aplica la selección propia de ese
 * cliente si la tiene; si no, los generales. Sin Stripe completo (llave + webhook) no hay ninguno.
 */
export async function sellablePlans(organizationId?: string): Promise<BillingPlan[]> {
  const cfg = await stripeConfig();
  if (!cfg.connected || !cfg.webhookReady) return [];
  const ids = (organizationId ? await clientPlanIds(organizationId) : null) ?? cfg.planIds;
  if (ids.length === 0) return [];
  return (await listOperatorPlans()).filter((p) => ids.includes(p.id) && isSellable(p));
}

export async function createCheckout(
  organizationId: string,
  planId: string
): Promise<{ ok: true; url: string } | { ok: false; error: string }> {
  const plan = (await sellablePlans(organizationId)).find((p) => p.id === planId);
  if (!plan) return { ok: false, error: "Ese plan no está disponible para pago en línea" };
  const client = (await listClientOrganizations()).find((c) => c.id === organizationId);
  if (!client) return { ok: false, error: "Cliente no encontrado" };

  const base = getEnv().APP_BASE_URL.replace(/\/+$/, "");
  const interval = stripeInterval(plan.billingCycle);
  const product = getOperator().platformName;

  const f = new URLSearchParams();
  f.set("mode", interval ? "subscription" : "payment");
  f.set("success_url", `${base}/account?pago=ok`);
  f.set("cancel_url", `${base}/account?pago=cancelado`);
  f.set("locale", "es");
  f.set("client_reference_id", organizationId);
  if (client.ownerEmail) f.set("customer_email", client.ownerEmail);
  f.set("line_items[0][quantity]", "1");
  f.set("line_items[0][price_data][currency]", plan.currency.toLowerCase());
  f.set("line_items[0][price_data][unit_amount]", String(withIvaCents(plan.priceCents)));
  f.set("line_items[0][price_data][product_data][name]", `${product} — ${plan.name} (IVA 16% incluido)`);
  if (plan.description) f.set("line_items[0][price_data][product_data][description]", plan.description.slice(0, 500));
  if (interval) f.set("line_items[0][price_data][recurring][interval]", interval);
  // Lo que el negocio ya consumió de IA y voz (del operador, con sus multiplicadores) y aún no se cobró se suma a este primer
  // cobro como UNA línea de pago único. Las renovaciones lo suman solas (`invoice.created`). `usage_to` queda en los
  // metadatos: al confirmarse el pago se avanza «cobrado hasta» para no cobrarlo dos veces.
  const charge = await getUsageCharge(organizationId);
  const usage = usageInvoiceLine(charge, plan.currency, product);
  if (usage) {
    f.set("line_items[1][quantity]", "1");
    f.set("line_items[1][price_data][currency]", usage.currency);
    f.set("line_items[1][price_data][unit_amount]", String(usage.amountCents));
    f.set("line_items[1][price_data][product_data][name]", usage.description);
  }
  const meta: Record<string, string> = { org_id: organizationId, plan_id: plan.id };
  if (usage) {
    meta.usage_cents = String(usage.amountCents);
    meta.usage_to = charge.to;
  }
  for (const [k, v] of Object.entries(meta)) {
    f.set(`metadata[${k}]`, v);
    f.set(interval ? `subscription_data[metadata][${k}]` : `payment_intent_data[metadata][${k}]`, v);
  }

  const r = await stripe<{ url: string | null }>("/checkout/sessions", { method: "POST", form: f });
  if (!r.ok) return { ok: false, error: r.error };
  return r.data.url ? { ok: true, url: r.data.url } : { ok: false, error: "Stripe no devolvió el link de pago" };
}

/** Verifica la firma del webhook con el secreto guardado. */
export async function verifyWebhook(raw: string, header: string | null): Promise<boolean> {
  return verifyStripeSignature(await getWebhookSecret(), raw, header);
}

type Obj = Record<string, unknown>;
const asObj = (v: unknown): Obj => (v && typeof v === "object" ? (v as Obj) : {});
const asStr = (v: unknown): string | null => (typeof v === "string" && v ? v : null);

/** El cobro del checkout ya incluía el consumo pendiente (`usage_to`): avanza «cobrado hasta». Idempotente por `ref`. */
async function commitCheckoutUsage(orgId: string, meta: Obj | Record<string, string>, ref: string): Promise<void> {
  const to = asStr((meta as Obj).usage_to);
  if (!to || Number((meta as Obj).usage_cents ?? 0) <= 0) return;
  const when = new Date(to);
  if (Number.isNaN(when.getTime())) return;
  await commitUsageCharge(orgId, when, ref);
}

/**
 * Cada renovación de una suscripción (`invoice.created`, la factura aún en borrador): suma UNA línea «Consumo de IA y voz»
 * con lo consumido desde la última factura que lo cobró, con IVA, y avanza «cobrado hasta». Seguro ante reintentos: el
 * corte es la hora de creación de la factura, la línea de Stripe lleva llave de idempotencia por factura y el avance es
 * idempotente por factura. Lanza si algo falla para que Stripe reintente.
 */
async function addUsageToInvoice(inv: Obj): Promise<void> {
  if (inv.billing_reason !== "subscription_cycle") return;
  // Solo un borrador admite líneas nuevas; una factura ya cerrada no se toca (el consumo queda para la siguiente).
  if (inv.status !== "draft") return;
  const invoiceId = asStr(inv.id);
  const customer = asStr(inv.customer);
  const subId = asStr(inv.subscription) ?? asStr(asObj(asObj(inv.parent).subscription_details).subscription);
  if (!invoiceId || !customer || !subId) return;
  const sub = await stripe<{ metadata?: Record<string, string> }>(`/subscriptions/${encodeURIComponent(subId)}`);
  if (!sub.ok) throw new Error(sub.error);
  const orgId = sub.data.metadata?.org_id;
  if (!orgId) return;

  const created = Number(inv.created);
  const toDate = new Date((Number.isFinite(created) && created > 0 ? created : Date.now() / 1000) * 1000);
  const charge = await getUsageCharge(orgId, toDate);
  const line = usageInvoiceLine(charge, asStr(inv.currency) ?? "mxn", getOperator().platformName);
  if (!line) return; // sin consumo, o todavía muy poco: se acumula para la siguiente factura

  const f = new URLSearchParams();
  f.set("customer", customer);
  f.set("invoice", invoiceId);
  f.set("amount", String(line.amountCents));
  f.set("currency", line.currency);
  f.set("description", line.description);
  f.set("metadata[org_id]", orgId);
  f.set("metadata[usage_to]", toDate.toISOString());
  const item = await stripe<{ id: string }>("/invoiceitems", { method: "POST", form: f, idempotencyKey: `usage-${invoiceId}` });
  if (!item.ok) throw new Error(item.error);
  await commitUsageCharge(orgId, toDate, invoiceId);
}

/** Procesa un evento ya verificado. Lanza si algo falla para que Stripe reintente. */
export async function handleStripeEvent(event: { id: string; type: string; data: { object: unknown } }): Promise<void> {
  const db = getDb();
  // Idempotencia: Stripe puede reenviar el mismo evento.
  const claimed = await db.insert(schema.stripeEvent).values({ id: event.id }).onConflictDoNothing().returning({ id: schema.stripeEvent.id });
  if (claimed.length === 0) return;
  try {
    const o = asObj(event.data.object);
    if (event.type === "checkout.session.completed" || event.type === "checkout.session.async_payment_succeeded") {
      // Las suscripciones se cobran por invoice.paid; aquí solo pagos únicos ya pagados.
      if (o.mode !== "payment" || o.payment_status !== "paid") return;
      const meta = asObj(o.metadata);
      const orgId = asStr(meta.org_id) ?? asStr(o.client_reference_id);
      if (!orgId) return;
      await applyPayment({ ref: String(o.id), orgId, planId: asStr(meta.plan_id), amountCents: Number(o.amount_total ?? 0), currency: asStr(o.currency) ?? "mxn" });
      await commitCheckoutUsage(orgId, meta, String(o.id));
    } else if (event.type === "invoice.created") {
      await addUsageToInvoice(o);
    } else if (event.type === "invoice.paid") {
      const subId = asStr(o.subscription) ?? asStr(asObj(asObj(o.parent).subscription_details).subscription);
      if (!subId) return;
      const sub = await stripe<{ metadata?: Record<string, string> }>(`/subscriptions/${encodeURIComponent(subId)}`);
      if (!sub.ok) throw new Error(sub.error);
      const orgId = sub.data.metadata?.org_id;
      if (!orgId) return;
      await applyPayment({ ref: String(o.id), orgId, planId: sub.data.metadata?.plan_id ?? null, amountCents: Number(o.amount_paid ?? 0), currency: asStr(o.currency) ?? "mxn" });
      // El primer cobro de una suscripción trae el consumo que el checkout sumó: aquí se da por cobrado.
      if (o.billing_reason === "subscription_create") await commitCheckoutUsage(orgId, sub.data.metadata ?? {}, String(o.id));
    }
  } catch (e) {
    await db.delete(schema.stripeEvent).where(eq(schema.stripeEvent.id, event.id));
    throw e;
  }
}
