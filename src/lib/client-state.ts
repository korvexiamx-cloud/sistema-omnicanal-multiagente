import type { BillingCycle } from "@/lib/billing-cycle";

const DAY = 86_400_000;
const dayOf = (iso: string) => Date.parse(`${iso.slice(0, 10)}T00:00:00Z`);

/** Días de calendario que faltan para una fecha: 0 = hoy, negativo = ya pasó. UNA sola cuenta para todas las pantallas. */
export function daysUntil(iso: string, now = new Date()): number {
  return Math.round((dayOf(iso) - dayOf(now.toISOString())) / DAY);
}

/** «Vence en 3 d», «Vence hoy», «Vencido hace 4 d». */
export function dueLabel(days: number): string {
  if (days < 0) return `Vencido hace ${-days} d`;
  if (days === 0) return "Vence hoy";
  return `Vence en ${days} d`;
}

export type ClientState = "active" | "soon" | "overdue" | "suspended" | "noplan";
export const SOON_DAYS = 7;

export type StateInput = {
  status: "active" | "suspended";
  billingCycle: BillingCycle | null;
  nextPaymentDueAt: string | null;
  planCatalogItemId: string | null;
  planAmountCents: number | null;
};

/** Suspendido > sin plan (nada que cobrar) > vencido > por vencer (próximos 7 días) > al día. */
export function clientState(c: StateInput, now = new Date()): ClientState {
  if (c.status === "suspended") return "suspended";
  if (c.billingCycle === "vitalicio") return "active";
  if (!c.nextPaymentDueAt) return !c.planCatalogItemId && c.planAmountCents == null ? "noplan" : "active";
  const left = daysUntil(c.nextPaymentDueAt, now);
  if (left < 0) return "overdue";
  return left <= SOON_DAYS ? "soon" : "active";
}

export const STATE_LABEL: Record<ClientState, string> = {
  active: "Al día",
  soon: "Por vencer",
  overdue: "Vencido",
  suspended: "Suspendido",
  noplan: "Sin plan",
};

export type Reminder = { id: string; name: string; email: string | null; days: number; dueDate: string; level: "vencido" | "hoy" | "3" | "7" };
const WINDOW_DAYS = 7;

/** Avisos de vencimiento: cualquier fecha a 7 días o menos, o ya pasada. Se calculan al vuelo, sin cola ni envíos automáticos. */
export function remindersFor(
  clients: (StateInput & { id: string; name: string; ownerEmail: string | null })[],
  now = new Date()
): Reminder[] {
  const out: Reminder[] = [];
  for (const c of clients) {
    if (c.status === "suspended" || !c.nextPaymentDueAt || c.billingCycle === "vitalicio") continue;
    const days = daysUntil(c.nextPaymentDueAt, now);
    if (days > WINDOW_DAYS) continue;
    out.push({ id: c.id, name: c.name, email: c.ownerEmail, days, dueDate: c.nextPaymentDueAt, level: days < 0 ? "vencido" : days === 0 ? "hoy" : days <= 3 ? "3" : "7" });
  }
  return out.sort((a, b) => a.days - b.days);
}
