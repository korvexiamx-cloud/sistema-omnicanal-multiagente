/**
 * Cobro en línea del operador a sus clientes. El CRM no toca Stripe: le pide al
 * panel Administrador (que guarda la llave) los planes habilitados y el link de
 * pago, autenticándose con la misma ADMIN_SERVICE_KEY. Si el panel no responde
 * o no tiene Stripe configurado, "Mi plan" simplemente no muestra pagos.
 */

import { getOperator } from "@/lib/operator";

type PayablePlan = {
  id: string;
  name: string;
  description: string | null;
  priceCents: number;
  ivaRate?: number;
  totalCents?: number;
  currency: string;
  billingCycle: "semanal" | "mensual" | "anual" | "dias" | "vitalicio" | null;
  durationDays: number | null;
  maxUsers: number | null;
  maxLocations: number | null;
  maxAgents?: number | null;
  autoRenew: boolean;
};

function panel(): { base: string; key: string } | null {
  const key = process.env.ADMIN_SERVICE_KEY;
  if (!key) return null;
  const base = getOperator().panelUrl;
  return { base, key };
}

export async function listPayablePlans(organizationId: string): Promise<PayablePlan[]> {
  const p = panel();
  if (!p) return [];
  try {
    const res = await fetch(`${p.base}/api/billing/plans?organizationId=${encodeURIComponent(organizationId)}`, {
      cache: "no-store",
      signal: AbortSignal.timeout(8_000),
      headers: { authorization: `Bearer ${p.key}` },
    });
    if (!res.ok) return [];
    return ((await res.json()) as { plans?: PayablePlan[] }).plans ?? [];
  } catch {
    return [];
  }
}

export async function createPaymentLink(
  organizationId: string,
  planId: string
): Promise<{ ok: true; url: string } | { ok: false; message: string }> {
  const p = panel();
  if (!p) return { ok: false, message: "El pago en línea no está disponible" };
  try {
    const res = await fetch(`${p.base}/api/billing/checkout`, {
      method: "POST",
      cache: "no-store",
      signal: AbortSignal.timeout(20_000),
      headers: { authorization: `Bearer ${p.key}`, "content-type": "application/json" },
      body: JSON.stringify({ organizationId, planId }),
    });
    const body = (await res.json().catch(() => null)) as { url?: string; error?: { message?: string } } | null;
    if (!res.ok || !body?.url) return { ok: false, message: body?.error?.message ?? "No se pudo generar el link de pago" };
    return { ok: true, url: body.url };
  } catch {
    return { ok: false, message: "No se pudo conectar con el servicio de pagos" };
  }
}
