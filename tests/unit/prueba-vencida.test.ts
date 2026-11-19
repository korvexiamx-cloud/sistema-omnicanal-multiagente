import { describe, expect, it } from "vitest";
import { isPaymentOverdue, isPlanLocked, isTrialAccount, isTrialExpired, type PlanFields } from "@/lib/trial";

const NOW = new Date("2026-11-10T12:00:00Z");
const days = (n: number) => new Date(NOW.getTime() + n * 86_400_000);

const trial = (due: Date | null): PlanFields => ({
  billingCycle: "dias",
  planCatalogItemId: null,
  planAmountCents: null,
  nextPaymentDueAt: due,
});

describe("prueba de autoservicio", () => {
  it("una prueba vigente no está bloqueada", () => {
    expect(isTrialAccount(trial(days(3)))).toBe(true);
    expect(isTrialExpired(trial(days(3)), NOW)).toBe(false);
    expect(isPlanLocked(trial(days(3)), NOW)).toBe(false);
  });

  it("se bloquea justo al llegar la fecha y después", () => {
    expect(isPlanLocked(trial(new Date(NOW)), NOW)).toBe(true);
    expect(isPlanLocked(trial(days(-1)), NOW)).toBe(true);
    expect(isPlanLocked(trial(new Date(NOW.getTime() + 1)), NOW)).toBe(false);
  });

  it("sin fecha no vence", () => {
    expect(isTrialExpired(trial(null), NOW)).toBe(false);
  });

  it("al pagar un plan del catálogo deja de ser prueba y se desbloquea", () => {
    const paid: PlanFields = { billingCycle: "mensual", planCatalogItemId: "plan_1", planAmountCents: 119900, nextPaymentDueAt: days(30) };
    expect(isTrialAccount(paid)).toBe(false);
    expect(isPlanLocked(paid, NOW)).toBe(false);
  });

  it("un plan del catálogo con ciclo «días» no es prueba, pero con la fecha vencida sí se bloquea por pago", () => {
    const f: PlanFields = { billingCycle: "dias", planCatalogItemId: "plan_trial", planAmountCents: null, nextPaymentDueAt: days(-5) };
    expect(isTrialAccount(f)).toBe(false);
    expect(isPlanLocked(f, NOW)).toBe(true);
    expect(isPlanLocked({ ...f, nextPaymentDueAt: days(5) }, NOW)).toBe(false);
  });

  it("un plan semanal de $0 con el pago vencido se bloquea (caso real) y al pagar se libera", () => {
    const f: PlanFields = { billingCycle: "semanal", planCatalogItemId: "plan_prueba", planAmountCents: 0, nextPaymentDueAt: days(-2) };
    expect(isPaymentOverdue(f, NOW)).toBe(true);
    expect(isPlanLocked(f, NOW)).toBe(true);
    expect(isPlanLocked({ ...f, nextPaymentDueAt: days(7) }, NOW)).toBe(false);
  });

  it("precio a mano con pago vencido se bloquea", () => {
    const f: PlanFields = { billingCycle: "mensual", planCatalogItemId: null, planAmountCents: 80000, nextPaymentDueAt: days(-20) };
    expect(isPlanLocked(f, NOW)).toBe(true);
  });

  it("un plan vitalicio nunca vence y sin fecha tampoco", () => {
    expect(isPlanLocked({ billingCycle: "vitalicio", planCatalogItemId: "p", planAmountCents: 1, nextPaymentDueAt: days(-900) }, NOW)).toBe(false);
    expect(isPlanLocked({ billingCycle: "mensual", planCatalogItemId: "p", planAmountCents: 1, nextPaymentDueAt: null }, NOW)).toBe(false);
  });

  it("sin plan de ningún tipo sigue bloqueado, como siempre", () => {
    expect(isPlanLocked({ billingCycle: null, planCatalogItemId: null, planAmountCents: null, nextPaymentDueAt: null }, NOW)).toBe(true);
  });
});
