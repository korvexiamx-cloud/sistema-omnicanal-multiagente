import { describe, expect, it } from "vitest";
import { isProviderId, pickProvider, PROVIDER_LABEL, PAYMENT_PROVIDERS } from "@/server/payments/providers";

describe("proveedores de pago", () => {
  it("cada proveedor tiene etiqueta", () => {
    for (const id of PAYMENT_PROVIDERS) expect(PROVIDER_LABEL[id]).toBeTruthy();
  });

  it("reconoce ids válidos", () => {
    expect(isProviderId("stripe")).toBe(true);
    expect(isProviderId("paypal")).toBe(true);
    expect(isProviderId("bitcoin")).toBe(false);
    expect(isProviderId(null)).toBe(false);
  });

  it("usa la preferencia si está conectada; si no, el primero conectado", () => {
    expect(pickProvider(["stripe", "paypal"], "paypal")).toBe("paypal");
    expect(pickProvider(["stripe", "paypal"], "mercadopago")).toBe("stripe");
    expect(pickProvider(["mercadopago"], null)).toBe("mercadopago");
  });

  it("sin nada conectado no hay con qué cobrar", () => {
    expect(pickProvider([], "stripe")).toBeNull();
    expect(pickProvider([], null)).toBeNull();
  });
});
