/**
 * Prueba de autoservicio (7 días) y bloqueo por falta de plan. Parte PURA y probada: nada aquí toca la base.
 *
 * Una cuenta de autoservicio nace con ciclo «días», SIN plan del catálogo y SIN monto (ver `activateSignupRequest`).
 * Esa combinación es lo que se llama prueba: cuando su fecha pasa, el CRM queda bloqueado salvo «Mi plan» y el agente
 * en pausa hasta que se pague. Lo mismo pasa con cualquier plan cuyo pago ya venció (`isPaymentOverdue`).
 */

export type PlanFields = {
  billingCycle: string | null;
  planCatalogItemId: string | null;
  planAmountCents: number | null;
  nextPaymentDueAt: Date | null;
};

/** ¿Es una cuenta en prueba (ciclo «días», sin plan del catálogo y sin monto)? */
export function isTrialAccount(f: PlanFields): boolean {
  return f.billingCycle === "dias" && !f.planCatalogItemId && f.planAmountCents == null;
}

/** ¿Era una prueba y su fecha ya llegó? Sin fecha no vence (algo la dejó abierta a propósito). */
export function isTrialExpired(f: PlanFields, now: Date = new Date()): boolean {
  return isTrialAccount(f) && f.nextPaymentDueAt != null && f.nextPaymentDueAt.getTime() <= now.getTime();
}

/**
 * ¿Pasó la fecha de su próximo pago? Aplica a TODO plan con fecha (catálogo, precio a mano, semanal, mensual…). Sin fecha
 * no vence, y un plan «vitalicio» nunca. Pagar mueve la fecha (`mark-paid` / cobro) y el bloqueo se levanta solo.
 */
export function isPaymentOverdue(f: PlanFields, now: Date = new Date()): boolean {
  return f.billingCycle !== "vitalicio" && f.nextPaymentDueAt != null && f.nextPaymentDueAt.getTime() <= now.getTime();
}

/** Bloqueo por plan: sin plan de ningún tipo, prueba vencida o pago vencido. */
export function isPlanLocked(f: PlanFields, now: Date = new Date()): boolean {
  const noPlan = !f.planCatalogItemId && !f.billingCycle && f.planAmountCents == null;
  return noPlan || isTrialExpired(f, now) || isPaymentOverdue(f, now);
}
