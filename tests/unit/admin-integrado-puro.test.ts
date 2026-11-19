import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { dueDateFor, parseCycle } from "@/lib/billing-cycle";
import { clientState, daysUntil, dueLabel, remindersFor, type StateInput } from "@/lib/client-state";
import { ivaCents, priceWithIvaLabel, withIvaCents } from "@/lib/iva";
import { addDays, dueAfterPayment, effectiveStatus, graceUntil, isLicenseKey } from "@/lib/license-status";
import { verifyStripeSignature } from "@/lib/stripe-signature";
import { usageInvoiceLine } from "@/lib/usage-invoice";
import { aiBilled, billed, lastMonths, owes, profit, realCost, voiceBilled, type BillingClient } from "@/lib/ai-billing";
import { isStripeKey, isWebhookSecret, parseIdList } from "@/server/admin/stripe-config";

/** Lo puro del panel de administración integrado (antes vivía en el panel aparte). */

const NOW = new Date("2026-06-15T12:00:00Z");

describe("ciclos de cobro", () => {
  it("calcula el próximo cobro y respeta vitalicio / sin ciclo", () => {
    const from = new Date("2026-01-31T12:00:00Z");
    expect(dueDateFor("semanal", null, from)).toBe("2026-02-07");
    expect(dueDateFor("dias", 10, from)).toBe("2026-02-10");
    expect(dueDateFor("dias", null, from)).toBe("2026-02-07");
    expect(dueDateFor("anual", null, from)).toBe("2027-01-31");
    expect(dueDateFor("vitalicio", null, from)).toBe("");
    expect(dueDateFor(null, null, from)).toBe("");
  });
  it("parseCycle solo acepta ciclos conocidos", () => {
    expect(parseCycle("mensual")).toBe("mensual");
    expect(parseCycle("quincenal")).toBeNull();
    expect(parseCycle("")).toBeNull();
  });
});

describe("IVA", () => {
  it("suma 16% redondeado y arma la etiqueta", () => {
    expect(ivaCents(59900)).toBe(9584);
    expect(withIvaCents(100000)).toBe(116000);
    expect(priceWithIvaLabel(100000, "MXN")).toContain("+ IVA =");
  });
});

describe("estado de un cliente", () => {
  const base: StateInput = { status: "active", billingCycle: "mensual", nextPaymentDueAt: "2026-07-30", planCatalogItemId: "plan_1", planAmountCents: 1000 };
  it("prioriza suspendido > sin plan > vencido > por vencer > al día", () => {
    expect(clientState({ ...base, status: "suspended" }, NOW)).toBe("suspended");
    expect(clientState({ ...base, nextPaymentDueAt: null, planCatalogItemId: null, planAmountCents: null }, NOW)).toBe("noplan");
    expect(clientState({ ...base, nextPaymentDueAt: "2026-06-10" }, NOW)).toBe("overdue");
    expect(clientState({ ...base, nextPaymentDueAt: "2026-06-20" }, NOW)).toBe("soon");
    expect(clientState(base, NOW)).toBe("active");
    expect(clientState({ ...base, billingCycle: "vitalicio", nextPaymentDueAt: "2020-01-01" }, NOW)).toBe("active");
  });
  it("cuenta los días por fecha de calendario, no por horas", () => {
    expect(daysUntil("2026-06-15T23:59:00Z", NOW)).toBe(0);
    expect(daysUntil("2026-06-12", NOW)).toBe(-3);
    expect(dueLabel(-4)).toBe("Vencido hace 4 d");
    expect(dueLabel(0)).toBe("Vence hoy");
    expect(dueLabel(3)).toBe("Vence en 3 d");
  });
  it("los avisos incluyen lo vencido y lo de los próximos 7 días, ordenado, sin suspendidos ni vitalicios", () => {
    const mk = (id: string, due: string | null, extra: Partial<StateInput> = {}) => ({ ...base, id, name: id, ownerEmail: null, nextPaymentDueAt: due, ...extra });
    const r = remindersFor(
      [mk("a", "2026-06-20"), mk("b", "2026-06-10"), mk("c", "2026-06-15"), mk("d", "2026-07-30"), mk("e", "2026-06-16", { status: "suspended" }), mk("f", "2026-06-16", { billingCycle: "vitalicio" }), mk("g", null)],
      NOW
    );
    expect(r.map((x) => [x.id, x.level])).toEqual([["b", "vencido"], ["c", "hoy"], ["a", "7"]]);
  });
});

describe("licencias de instancias", () => {
  it("valida el formato de la clave antes de consultar", () => {
    expect(isLicenseKey(`lic_${"a".repeat(32)}`)).toBe(true);
    expect(isLicenseKey(`lic_${"A".repeat(32)}`)).toBe(false);
    expect(isLicenseKey("lic_corta")).toBe(false);
    expect(isLicenseKey(`x_${"a".repeat(32)}`)).toBe(false);
  });
  it("activa, gracia y suspendida según el vencimiento y la pausa", () => {
    const r = { paused: false, dueDate: "2026-06-10", graceDays: 5 };
    expect(effectiveStatus({ ...r, dueDate: "2026-06-15" }, NOW)).toBe("active");
    expect(effectiveStatus(r, NOW)).toBe("grace");
    expect(graceUntil(r)).toBe("2026-06-15");
    expect(effectiveStatus({ ...r, dueDate: "2026-06-01" }, NOW)).toBe("suspended");
    expect(effectiveStatus({ ...r, dueDate: "2030-01-01", paused: true }, NOW)).toBe("suspended");
  });
  it("un pago extiende 30 días desde lo que sea más tarde: el vencimiento o hoy", () => {
    expect(dueAfterPayment("2026-06-25", NOW)).toBe("2026-07-25");
    expect(dueAfterPayment("2026-05-01", NOW)).toBe("2026-07-15");
    expect(addDays("2026-02-27", 3)).toBe("2026-03-02");
  });
});

describe("firma del webhook de Stripe", () => {
  const secret = "whsec_" + "a".repeat(20);
  const body = '{"id":"evt_1"}';
  const sign = (t: number, s = secret) => `t=${t},v1=${createHmac("sha256", s).update(`${t}.${body}`).digest("hex")}`;
  const t = Math.floor(NOW.getTime() / 1000);
  it("acepta la firma correcta y rechaza cuerpo alterado, secreto distinto, firma vieja y entradas vacías", () => {
    expect(verifyStripeSignature(secret, body, sign(t), NOW.getTime())).toBe(true);
    expect(verifyStripeSignature(secret, body + " ", sign(t), NOW.getTime())).toBe(false);
    expect(verifyStripeSignature(secret, body, sign(t, "whsec_otro"), NOW.getTime())).toBe(false);
    expect(verifyStripeSignature(secret, body, sign(t - 301), NOW.getTime())).toBe(false);
    expect(verifyStripeSignature(null, body, sign(t), NOW.getTime())).toBe(false);
    expect(verifyStripeSignature(secret, body, null, NOW.getTime())).toBe(false);
    expect(verifyStripeSignature(secret, body, "t=abc,v1=00", NOW.getTime())).toBe(false);
  });
  it("acepta varias firmas v1 (rotación de secretos) si alguna coincide", () => {
    const good = sign(t).split("v1=")[1];
    expect(verifyStripeSignature(secret, body, `t=${t},v1=deadbeef,v1=${good}`, NOW.getTime())).toBe(true);
  });
});

describe("configuración de Stripe", () => {
  it("reconoce llaves y secretos con su forma, sin aceptar basura", () => {
    expect(isStripeKey("sk_test_" + "A1".repeat(10))).toBe(true);
    expect(isStripeKey("rk_live_" + "a".repeat(20))).toBe(true);
    expect(isStripeKey("pk_test_" + "a".repeat(20))).toBe(false);
    expect(isStripeKey("sk_test_corta")).toBe(false);
    expect(isWebhookSecret("whsec_" + "a".repeat(20))).toBe(true);
    expect(isWebhookSecret("whsec_x")).toBe(false);
  });
  it("lee listas de ids guardadas y tolera lo ilegible", () => {
    expect(parseIdList(null)).toBeNull();
    expect(parseIdList('["a","b"]')).toEqual(["a", "b"]);
    expect(parseIdList('["a",1,null]')).toEqual(["a"]);
    expect(parseIdList("{no")).toBeNull();
    expect(parseIdList('{"a":1}')).toBeNull();
  });
});

describe("línea de consumo en la factura", () => {
  const sub = { subtotalMxnCents: 25000, subtotalUsdCents: 1400 };
  it("elige la moneda de la factura y suma el IVA", () => {
    const l = usageInvoiceLine(sub, "MXN", "Producto");
    expect(l).toMatchObject({ amountCents: withIvaCents(25000), currency: "mxn" });
    expect(l?.description).toContain("Producto");
    expect(usageInvoiceLine(sub, "usd", "Producto")?.amountCents).toBe(withIvaCents(1400));
  });
  it("no cobra otra moneda ni menos del mínimo (se acumula)", () => {
    expect(usageInvoiceLine(sub, "eur", "P")).toBeNull();
    expect(usageInvoiceLine({ subtotalMxnCents: 999, subtotalUsdCents: 50 }, "mxn", "P")).toBeNull();
    expect(usageInvoiceLine({ subtotalMxnCents: Number.NaN, subtotalUsdCents: 0 }, "mxn", "P")).toBeNull();
  });
});

describe("cobro de IA y voz por mes", () => {
  const c: BillingClient = { aiKeyMode: "operator", aiCostMultiplier: 2, fishKeyConfigured: true, voiceCostMultiplier: 3 };
  const u = { calls: 10, costUsd: 1.5, voiceCalls: 4, voiceCostUsd: 0.5 };
  it("cobra lo del operador con su multiplicador y calcula la ganancia", () => {
    expect(aiBilled(c, u)).toBe(3);
    expect(voiceBilled(c, u)).toBe(1.5);
    expect(billed(c, u)).toBe(4.5);
    expect(realCost(c, u)).toBe(2);
    expect(profit(c, u)).toBe(2.5);
    expect(owes(c)).toBe(true);
  });
  it("con llave propia y sin Fish del operador no hay deuda", () => {
    const own: BillingClient = { aiKeyMode: "own", aiCostMultiplier: 5, fishKeyConfigured: false, voiceCostMultiplier: 5 };
    expect(owes(own)).toBe(false);
    expect(billed(own, u)).toBe(0);
    expect(profit(own, u)).toBe(0);
  });
  it("un multiplicador menor a 1 se toma como 1 (al costo) y sin consumo todo es 0", () => {
    expect(aiBilled({ ...c, aiCostMultiplier: 0.2 }, u)).toBe(1.5);
    expect(billed(c, undefined)).toBe(0);
  });
  it("lista los últimos meses con el actual primero", () => {
    expect(lastMonths(3, new Date("2026-02-10T00:00:00Z"))).toEqual(["2026-02", "2026-01", "2025-12"]);
  });
});
