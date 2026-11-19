/**
 * Cobro en línea del operador a sus clientes. Todo ocurre dentro del CRM: la llave de Stripe vive cifrada en la base
 * (Administración → Formato de pago) y el link de pago lo genera `server/admin/stripe.ts`. Si Stripe no está
 * configurado, «Mi plan» simplemente no muestra pagos.
 */

import { getPlatform } from "@/lib/platform-mode";
import { IVA_RATE, withIvaCents } from "@/lib/iva";
import { createCheckout, sellablePlans, stripeInterval } from "@/server/admin/stripe";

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

export async function listPayablePlans(organizationId: string): Promise<PayablePlan[]> {
  if (!getPlatform().adminApi) return [];
  try {
    const plans = await sellablePlans(organizationId);
    return plans.map((p) => ({
      id: p.id,
      name: p.name,
      description: p.description,
      priceCents: p.priceCents,
      ivaRate: IVA_RATE,
      totalCents: withIvaCents(p.priceCents),
      currency: p.currency,
      billingCycle: p.billingCycle,
      durationDays: p.durationDays,
      maxUsers: p.maxUsers,
      maxLocations: p.maxLocations,
      maxAgents: p.maxAgents,
      autoRenew: stripeInterval(p.billingCycle) !== null,
    }));
  } catch (err) {
    console.error("[pagos] no se pudieron leer los planes:", err);
    return [];
  }
}

export async function createPaymentLink(
  organizationId: string,
  planId: string
): Promise<{ ok: true; url: string } | { ok: false; message: string }> {
  if (!getPlatform().adminApi) return { ok: false, message: "El pago en línea no está disponible" };
  try {
    const r = await createCheckout(organizationId, planId);
    return r.ok ? { ok: true, url: r.url } : { ok: false, message: r.error };
  } catch (err) {
    console.error("[pagos] no se pudo generar el link:", err);
    return { ok: false, message: "No se pudo generar el link de pago" };
  }
}
