import { createHmac } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { isValidStripeSignature } from "@/server/payments/stripe";

/**
 * La firma de Stripe es la única puerta de un webhook que mueve leads a
 * "ganado" — nunca debe aceptar algo que no viene realmente de Stripe.
 */

const SECRET = "whsec_test_secret";

function signedHeader(rawBody: string, secret: string, t = Math.floor(Date.now() / 1000)) {
  const v1 = createHmac("sha256", secret).update(`${t}.${rawBody}`).digest("hex");
  return `t=${t},v1=${v1}`;
}

describe("isValidStripeSignature", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-01-01T00:00:00Z"));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("una firma correcta y reciente verifica", () => {
    const body = '{"type":"checkout.session.completed"}';
    const header = signedHeader(body, SECRET);
    expect(isValidStripeSignature(body, header, SECRET)).toBe(true);
  });

  it("con el secreto equivocado no verifica", () => {
    const body = '{"type":"checkout.session.completed"}';
    const header = signedHeader(body, "whsec_otro_secreto");
    expect(isValidStripeSignature(body, header, SECRET)).toBe(false);
  });

  it("un cuerpo modificado tras firmar no verifica", () => {
    const original = '{"type":"checkout.session.completed","amount":100}';
    const header = signedHeader(original, SECRET);
    const tampered = '{"type":"checkout.session.completed","amount":999999}';
    expect(isValidStripeSignature(tampered, header, SECRET)).toBe(false);
  });

  it("sin header de firma no verifica", () => {
    expect(isValidStripeSignature("{}", null, SECRET)).toBe(false);
  });

  it("una firma vieja (>5 min) se rechaza — protege contra reproducción", () => {
    const body = "{}";
    const oldTimestamp = Math.floor(Date.now() / 1000) - 600; // 10 minutos
    const header = signedHeader(body, SECRET, oldTimestamp);
    expect(isValidStripeSignature(body, header, SECRET)).toBe(false);
  });

  it("un header malformado no verifica", () => {
    expect(isValidStripeSignature("{}", "no-tiene-el-formato-esperado", SECRET)).toBe(
      false
    );
  });
});
