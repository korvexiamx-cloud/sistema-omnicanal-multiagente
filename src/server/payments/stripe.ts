import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Pagos (Stripe) — por REST directo, sin SDK (misma regla que los demás
 * conectores: nada de dependencias nuevas para hablar con un proveedor que ya
 * tiene una API REST simple). Un solo método de cobro: Payment Links, porque
 * no exige productos/precios predefinidos en el dashboard ni tokenizar nada
 * del lado del cliente — el CRM crea un link con el monto exacto del trato en
 * el momento, y el cliente paga desde su navegador como ya hace con
 * cualquier otro link que le llega por WhatsApp.
 */

const STRIPE_API_BASE = "https://api.stripe.com/v1";

export class StripeApiError extends Error {
  status: number;
  code: string | null;
  /** true = la secret key es inválida o fue revocada (nunca un hipo). */
  isAuthError: boolean;
  constructor(
    message: string,
    opts: { status: number; code?: string | null; isAuthError?: boolean }
  ) {
    super(message);
    this.name = "StripeApiError";
    this.status = opts.status;
    this.code = opts.code ?? null;
    this.isAuthError = opts.isAuthError ?? opts.status === 401;
  }
}

/** Cuerpo `application/x-www-form-urlencoded` con la notación de corchetes de Stripe. */
function toStripeForm(params: Record<string, string | number>): string {
  const usp = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) usp.set(key, String(value));
  return usp.toString();
}

async function stripeFetch<T>(
  secretKey: string,
  path: string,
  opts: { method?: "GET" | "POST"; form?: Record<string, string | number> } = {}
): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${STRIPE_API_BASE}${path}`, {
      method: opts.method ?? "GET",
      headers: {
        Authorization: `Bearer ${secretKey}`,
        ...(opts.form
          ? { "Content-Type": "application/x-www-form-urlencoded" }
          : {}),
      },
      body: opts.form ? toStripeForm(opts.form) : undefined,
      signal: AbortSignal.timeout(20_000),
    });
  } catch {
    throw new StripeApiError("No se pudo contactar Stripe", {
      status: 0,
      isAuthError: false,
    });
  }

  const text = await res.text();
  let json: unknown = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    // respuesta no-JSON: se conserva el texto crudo en el mensaje de error
  }

  if (!res.ok) {
    const err = (json as { error?: { message?: string; code?: string; type?: string } })
      ?.error;
    throw new StripeApiError(err?.message ?? `Stripe respondió ${res.status}`, {
      status: res.status,
      code: err?.code ?? null,
      isAuthError: res.status === 401,
    });
  }
  return json as T;
}

/** Verifica que la secret key funciona (contrato del botón "Probar"). */
export async function testStripeConnection(secretKey: string): Promise<void> {
  await stripeFetch(secretKey, "/balance");
}

type CreatePaymentLinkInput = {
  amountCents: number;
  currency: string;
  description: string;
  /** Metadata para reconciliar el webhook con el lead correcto. */
  leadId: string;
  organizationId: string;
};

type StripePaymentLink = { id: string; url: string };

/**
 * Monedas «sin decimales» de Stripe: su `unit_amount` va en unidades enteras,
 * no en centésimos. El CRM guarda todo en centavos, así que 1,000 CLP vive
 * como 100,000 y mandarlo tal cual cobraba 100 veces de más.
 */
const ZERO_DECIMAL_CURRENCIES = new Set(["CLP", "JPY", "KRW", "VND", "PYG", "UGX", "XAF", "XOF"]);

export function stripeUnitAmount(amountCents: number, currency: string): number {
  return ZERO_DECIMAL_CURRENCIES.has(currency.toUpperCase()) ? Math.round(amountCents / 100) : amountCents;
}

export async function createPaymentLink(
  secretKey: string,
  input: CreatePaymentLinkInput
): Promise<StripePaymentLink> {
  const json = await stripeFetch<{ id: string; url: string }>(
    secretKey,
    "/payment_links",
    {
      method: "POST",
      form: {
        "line_items[0][price_data][currency]": input.currency.toLowerCase(),
        "line_items[0][price_data][product_data][name]": input.description.slice(0, 250),
        "line_items[0][price_data][unit_amount]": stripeUnitAmount(input.amountCents, input.currency),
        "line_items[0][quantity]": 1,
        // Un link = un pago. Sin esto el mismo link se puede pagar varias veces (el cliente lo reenvía o paga dos veces):
        // la segunda sesión se ignoraba en silencio y el negocio cobraba sin registro, venta ni inventario.
        "restrictions[completed_sessions][limit]": 1,
        "metadata[lead_id]": input.leadId,
        "metadata[organization_id]": input.organizationId,
      },
    }
  );
  return { id: json.id, url: json.url };
}

/**
 * Desactiva el link en Stripe: el cliente que lo abra después ya no puede
 * pagar. Stripe no permite borrar un Payment Link, solo archivarlo. Idempotente.
 */
export async function deactivatePaymentLink(
  secretKey: string,
  stripePaymentLinkId: string
): Promise<void> {
  await stripeFetch(
    secretKey,
    `/payment_links/${encodeURIComponent(stripePaymentLinkId)}`,
    { method: "POST", form: { active: "false" } }
  );
}

/**
 * Conciliación sin webhook: las sesiones de Checkout nacidas de un Payment
 * Link. Si el webhook no llegó (secret equivocado, endpoint sin registrar),
 * esto sigue enterándose del pago.
 */
export async function listCheckoutSessionsForLink(
  secretKey: string,
  stripePaymentLinkId: string
): Promise<{ id: string; payment_status: string }[]> {
  const json = await stripeFetch<{ data: { id: string; payment_status: string }[] }>(
    secretKey,
    `/checkout/sessions?payment_link=${encodeURIComponent(stripePaymentLinkId)}&limit=10`
  );
  return json.data ?? [];
}

export type StripeCheckoutSessionCompleted = {
  id: string;
  payment_link: string | null;
  payment_status: string;
  metadata?: { lead_id?: string; organization_id?: string };
};

/**
 * Firma de Stripe: header `Stripe-Signature: t=<epoch>,v1=<hmac hex>`.
 * HMAC-SHA256 de `${t}.${rawBody}` con el secreto del webhook. Tolerancia de
 * 5 minutos contra reproducción de un evento capturado.
 */
export function isValidStripeSignature(
  rawBody: string,
  signatureHeader: string | null,
  webhookSecret: string
): boolean {
  if (!signatureHeader) return false;
  const parts = Object.fromEntries(
    signatureHeader.split(",").map((p) => {
      const [k, v] = p.split("=");
      return [k, v ?? ""];
    })
  );
  const t = parts.t;
  const v1 = parts.v1;
  if (!t || !v1) return false;

  const ageSeconds = Math.abs(Date.now() / 1000 - Number(t));
  if (!Number.isFinite(ageSeconds) || ageSeconds > 300) return false;

  const expected = createHmac("sha256", webhookSecret)
    .update(`${t}.${rawBody}`)
    .digest("hex");
  const a = Buffer.from(expected, "utf8");
  const b = Buffer.from(v1, "utf8");
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}
