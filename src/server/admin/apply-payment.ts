import { and, eq } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { dueDateFor } from "@/lib/billing-cycle";
import {
  listClientOrganizations,
  markClientPaid,
  reactivateClientOrganization,
  updateClientBilling,
  updateClientMaxAgents,
  updateClientMaxLocations,
  updateClientMaxUsers,
} from "@/server/admin/clients";
import { listOperatorPlans } from "@/server/admin/operator-plans";

export type PaymentInput = { ref: string; orgId: string; planId: string | null; amountCents: number; currency: string };

/**
 * Aplica un pago confirmado de Stripe: asigna el plan, extiende el vencimiento, registra el pago (comprobante) y
 * reactiva el servicio. Todo en el mismo proceso: ya no hay un panel aparte al que llamar.
 *
 * IDEMPOTENTE por `ref` (id del checkout session o del invoice). Cada paso terminado se guarda en `payment_step` y, si
 * Stripe reintenta porque un paso posterior falló, esos pasos NO se repiten (ni la extensión del vencimiento). Además,
 * `markClientPaid` recibe el `ref` como llave de idempotencia: devuelve el mismo folio si ya registró ese pago. Un `ref`
 * ya registrado en `stripe_payment` se ignora.
 */
export function applyPayment(p: PaymentInput): Promise<void> {
  // Dos eventos del mismo cobro llegando a la vez (completed + async_payment_succeeded) se atienden en fila.
  const prev = locks.get(p.ref) ?? Promise.resolve();
  const run = prev.catch(() => {}).then(() => applyOnce(p));
  locks.set(p.ref, run);
  return run.finally(() => {
    if (locks.get(p.ref) === run) locks.delete(p.ref);
  });
}

const locks = new Map<string, Promise<void>>();

async function applyOnce(p: PaymentInput): Promise<void> {
  const db = getDb();
  const [done] = await db.select({ ref: schema.stripePayment.ref }).from(schema.stripePayment).where(eq(schema.stripePayment.ref, p.ref)).limit(1);
  if (done) return;

  const getStep = async (step: string): Promise<string | null> => {
    const [row] = await db
      .select({ result: schema.paymentStep.result })
      .from(schema.paymentStep)
      .where(and(eq(schema.paymentStep.ref, p.ref), eq(schema.paymentStep.step, step)))
      .limit(1);
    return row?.result ?? null;
  };
  const setStep = async (step: string, result: unknown): Promise<void> => {
    await db
      .insert(schema.paymentStep)
      .values({ ref: p.ref, step, result: JSON.stringify(result) })
      .onConflictDoUpdate({ target: [schema.paymentStep.ref, schema.paymentStep.step], set: { result: JSON.stringify(result), at: new Date() } });
  };

  const c = (await listClientOrganizations()).find((x) => x.id === p.orgId);
  if (!c) throw new Error("Cliente no encontrado");
  const plan = p.planId ? (await listOperatorPlans()).find((x) => x.id === p.planId) : undefined;

  // 1) Plan y vencimiento. El vencimiento se calcula UNA vez y se guarda: en un reintento el cliente ya trae el
  // vencimiento extendido y recalcularlo lo sumaría de nuevo.
  const savedBilling = await getStep("billing");
  let due: string | null;
  if (savedBilling !== null) {
    due = (JSON.parse(savedBilling) as { due: string | null }).due;
  } else {
    const stillCurrent = c.nextPaymentDueAt && new Date(c.nextPaymentDueAt) > new Date();
    const current = stillCurrent ? new Date(c.nextPaymentDueAt!) : new Date();
    if (plan) {
      // Misma suscripción que sigue al corriente: se suma al vencimiento actual. Cambio de plan o vencido: desde hoy.
      const sameAndCurrent = c.planCatalogItemId === plan.id && stillCurrent;
      due = dueDateFor(plan.billingCycle, plan.durationDays, sameAndCurrent ? current : new Date()) || null;
      const r = await updateClientBilling(c.id, {
        planAmountCents: plan.priceCents,
        planCurrency: plan.currency,
        billingCycle: plan.billingCycle,
        nextPaymentDueAt: due,
        billingNotes: c.billingNotes,
        planCatalogItemId: plan.id,
      });
      if (!r.ok) throw new Error(r.message);
      await updateClientMaxUsers(c.id, plan.maxUsers);
      await updateClientMaxLocations(c.id, plan.maxLocations);
    } else {
      due = dueDateFor(c.billingCycle, null, current) || null;
    }
    await setStep("billing", { due });
  }

  // 1b) Agentes de IA del plan (igual que al asignar el plan a mano): sin esto, quien paga por su cuenta se queda con 1.
  if (plan && (await getStep("agents")) === null) {
    await updateClientMaxAgents(c.id, plan.maxAgents);
    await setStep("agents", true);
  }

  // 2) Registrar el pago: SOLO una vez por `ref` (paso local + llave de idempotencia). La referencia de Stripe también
  // viaja en las notas para auditar a mano.
  if ((await getStep("paid")) === null) {
    const paid = await markClientPaid(c.id, due, { method: "Stripe", notes: `Stripe ${p.ref}`, idempotencyKey: p.ref });
    await setStep("paid", { folio: paid.folio });
  }

  // 3) Reactivar si estaba suspendido (reactivar dos veces es inocuo, pero no se repite).
  if (c.status === "suspended" && (await getStep("reactivated")) === null) {
    await reactivateClientOrganization(c.id);
    await setStep("reactivated", true);
  }

  await db
    .insert(schema.stripePayment)
    .values({
      ref: p.ref,
      organizationId: c.id,
      orgName: c.brandName ?? c.name,
      planId: plan?.id ?? null,
      planName: plan?.name ?? null,
      amountCents: p.amountCents,
      currency: p.currency.toUpperCase(),
    })
    .onConflictDoNothing();
  await db.delete(schema.paymentStep).where(eq(schema.paymentStep.ref, p.ref));
}
