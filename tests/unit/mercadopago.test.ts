import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  buildPreferenceBody,
  isApprovedPaymentFor,
  isMpSandboxToken,
  isValidMpSignature,
  mpAmount,
  parseSignatureHeader,
  pickInitPoint,
  signatureManifest,
} from "@/lib/mercadopago";

const secret = "clave-secreta-de-prueba";
const ts = "1704908010";
const nowMs = 1704908010 * 1000 + 30_000;

function sign(dataId: string, requestId: string, t = ts) {
  return createHmac("sha256", secret).update(signatureManifest(dataId, requestId, t)).digest("hex");
}

describe("Mercado Pago: preferencia", () => {
  it("convierte centavos a decimal y arma la referencia de vuelta", () => {
    expect(mpAmount(123_45)).toBe(123.45);
    const body = buildPreferenceBody({
      paymentLinkId: "pl_1",
      leadId: "ld_1",
      organizationId: "org_1",
      amountCents: 150_000,
      currency: "mxn",
      description: "Servicio A",
      notificationUrl: "https://crm.example.com/api/webhooks/mercadopago/tok",
    });
    const item = (body.items as { unit_price: number; currency_id: string; title: string }[])[0]!;
    expect(item.unit_price).toBe(1500);
    expect(item.currency_id).toBe("MXN");
    expect(body.external_reference).toBe("pl_1");
    expect(body.notification_url).toContain("/api/webhooks/mercadopago/");
  });

  it("usa el link de sandbox solo con credenciales de prueba", () => {
    const pref = { init_point: "https://mp/real", sandbox_init_point: "https://mp/sandbox" };
    expect(isMpSandboxToken("TEST-123")).toBe(true);
    expect(pickInitPoint(pref, "TEST-123")).toBe("https://mp/sandbox");
    expect(pickInitPoint(pref, "APP_USR-123")).toBe("https://mp/real");
    expect(pickInitPoint({}, "APP_USR-123")).toBeNull();
  });
});

describe("Mercado Pago: firma de notificaciones", () => {
  it("lee la cabecera x-signature", () => {
    expect(parseSignatureHeader("ts=1704908010,v1=abc")).toEqual({ ts: "1704908010", v1: "abc" });
    expect(parseSignatureHeader("basura")).toBeNull();
    expect(parseSignatureHeader(null)).toBeNull();
  });

  it("acepta una firma correcta", () => {
    const ok = isValidMpSignature({
      signatureHeader: `ts=${ts},v1=${sign("98765", "req-1")}`,
      requestId: "req-1",
      dataId: "98765",
      secret,
      nowMs,
    });
    expect(ok).toBe(true);
  });

  it("el id alfanumérico se firma en minúsculas", () => {
    expect(signatureManifest("ABC123", "r", "1")).toBe("id:abc123;request-id:r;ts:1;");
  });

  it("rechaza firma alterada, otro id, otra clave, sin clave o vencida", () => {
    const good = `ts=${ts},v1=${sign("98765", "req-1")}`;
    const base = { signatureHeader: good, requestId: "req-1", dataId: "98765", secret, nowMs };
    expect(isValidMpSignature({ ...base, dataId: "11111" })).toBe(false);
    expect(isValidMpSignature({ ...base, requestId: "req-2" })).toBe(false);
    expect(isValidMpSignature({ ...base, secret: "otra" })).toBe(false);
    expect(isValidMpSignature({ ...base, secret: null })).toBe(false);
    expect(isValidMpSignature({ ...base, signatureHeader: `ts=${ts},v1=${"0".repeat(64)}` })).toBe(false);
    expect(isValidMpSignature({ ...base, nowMs: nowMs + 10 * 60_000 })).toBe(false);
    expect(isValidMpSignature({ ...base, signatureHeader: null })).toBe(false);
  });
});

describe("Mercado Pago: ¿pago aprobado de este cobro?", () => {
  const link = { id: "pl_1", amountCents: 150_000, currency: "MXN" };
  const pay = { status: "approved", external_reference: "pl_1", transaction_amount: 1500, currency_id: "MXN" };

  it("solo cuenta approved, del cobro correcto y por el monto", () => {
    expect(isApprovedPaymentFor(pay, link)).toBe(true);
    expect(isApprovedPaymentFor({ ...pay, status: "pending" }, link)).toBe(false);
    expect(isApprovedPaymentFor({ ...pay, status: "refunded" }, link)).toBe(false);
    expect(isApprovedPaymentFor({ ...pay, external_reference: "pl_2" }, link)).toBe(false);
    expect(isApprovedPaymentFor({ ...pay, transaction_amount: 10 }, link)).toBe(false);
    expect(isApprovedPaymentFor({ ...pay, currency_id: "USD" }, link)).toBe(false);
    expect(isApprovedPaymentFor({ ...pay, transaction_amount: 1600 }, link)).toBe(true);
  });
});
