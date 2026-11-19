import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Mercado Pago — parte PURA (sin red ni BD), para probarla sola: armado de la preferencia de cobro, verificación de la
 * firma de las notificaciones y la decisión de «¿esto es un pago aprobado de ESTE cobro?».
 *
 * Referencias: Checkout Pro (preferencias) y Notificaciones/Webhooks de Mercado Pago. Esta capa no ha sido verificada
 * contra el sandbox real: por eso el conector es opcional y apagado hasta que el negocio lo conecta.
 */

/** Centavos → decimal que espera Mercado Pago (`unit_price` es un número, no centavos). */
export function mpAmount(cents: number): number {
  return Math.round(cents) / 100;
}

type PreferenceInput = {
  paymentLinkId: string;
  leadId: string;
  organizationId: string;
  amountCents: number;
  currency: string;
  description: string;
  notificationUrl: string;
};

export function buildPreferenceBody(input: PreferenceInput): Record<string, unknown> {
  return {
    items: [
      {
        id: input.paymentLinkId,
        title: input.description.slice(0, 250) || "Pago",
        quantity: 1,
        unit_price: mpAmount(input.amountCents),
        currency_id: input.currency.toUpperCase(),
      },
    ],
    // Es lo que permite volver del webhook a nuestro cobro.
    external_reference: input.paymentLinkId,
    notification_url: input.notificationUrl,
    metadata: {
      payment_link_id: input.paymentLinkId,
      lead_id: input.leadId,
      organization_id: input.organizationId,
    },
  };
}

/** Las credenciales de prueba de Mercado Pago empiezan con «TEST-»: ahí se usa el link de sandbox. */
export function isMpSandboxToken(accessToken: string): boolean {
  return accessToken.trim().startsWith("TEST-");
}

export function pickInitPoint(
  pref: { init_point?: string; sandbox_init_point?: string },
  accessToken: string
): string | null {
  const url = isMpSandboxToken(accessToken) ? (pref.sandbox_init_point ?? pref.init_point) : pref.init_point;
  return url ?? null;
}

/** Cabecera `x-signature: ts=1704908010,v1=<hmac hex>`. */
export function parseSignatureHeader(header: string | null): { ts: string; v1: string } | null {
  if (!header) return null;
  const parts = Object.fromEntries(
    header.split(",").map((p) => {
      const i = p.indexOf("=");
      return [p.slice(0, i).trim(), p.slice(i + 1).trim()];
    })
  );
  const ts = parts.ts;
  const v1 = parts.v1;
  return ts && v1 ? { ts, v1 } : null;
}

/** Plantilla firmada: `id:<data.id>;request-id:<x-request-id>;ts:<ts>;` (el id en minúsculas si es alfanumérico). */
export function signatureManifest(dataId: string, requestId: string, ts: string): string {
  const id = /^[a-z0-9]+$/i.test(dataId) ? dataId.toLowerCase() : dataId;
  return `id:${id};request-id:${requestId};ts:${ts};`;
}

/**
 * Valida la firma de una notificación. `dataId` es el `data.id` de la URL (query string), `requestId` la cabecera
 * `x-request-id`. Tolerancia de 5 minutos contra reproducción. Sin clave secreta configurada se rechaza: una
 * notificación confirma un pago, no hay versión «sin firma» aceptable.
 */
export function isValidMpSignature(opts: {
  signatureHeader: string | null;
  requestId: string | null;
  dataId: string | null;
  secret: string | null;
  nowMs?: number;
}): boolean {
  const { signatureHeader, requestId, dataId, secret } = opts;
  if (!secret || !requestId || !dataId) return false;
  const sig = parseSignatureHeader(signatureHeader);
  if (!sig) return false;

  // `ts` viene en segundos (a veces milisegundos): se normaliza para medir la antigüedad.
  const tsNum = Number(sig.ts);
  if (!Number.isFinite(tsNum)) return false;
  const tsMs = tsNum > 1e12 ? tsNum : tsNum * 1000;
  if (Math.abs((opts.nowMs ?? Date.now()) - tsMs) > 5 * 60_000) return false;

  const expected = createHmac("sha256", secret).update(signatureManifest(dataId, requestId, sig.ts)).digest("hex");
  const a = Buffer.from(expected, "utf8");
  const b = Buffer.from(sig.v1, "utf8");
  return a.length === b.length && timingSafeEqual(a, b);
}

export type MpPayment = {
  id?: number | string;
  status?: string;
  external_reference?: string | null;
  transaction_amount?: number;
  currency_id?: string;
};

/**
 * ¿Es un pago APROBADO de este cobro y por (al menos) el monto esperado? Mercado Pago manda varias notificaciones por
 * pago (creado, pendiente, aprobado, devuelto…): solo `approved` cuenta, y se compara el monto para que un pago de otro
 * importe nunca marque pagado un cobro mayor.
 */
export function isApprovedPaymentFor(
  payment: MpPayment,
  link: { id: string; amountCents: number; currency: string }
): boolean {
  if (payment.status !== "approved") return false;
  if (payment.external_reference !== link.id) return false;
  if (typeof payment.transaction_amount !== "number") return false;
  if (payment.currency_id && payment.currency_id.toUpperCase() !== link.currency.toUpperCase()) return false;
  return Math.round(payment.transaction_amount * 100) >= link.amountCents;
}
