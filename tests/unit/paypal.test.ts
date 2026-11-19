import { describe, expect, it } from "vitest";
import {
  buildOrderBody,
  isCompletedOrderFor,
  isOrderCompleted,
  pickApproveUrl,
  ppAmount,
  ppBaseUrl,
  readEvent,
} from "@/lib/paypal";

const link = { id: "pl_1", amountCents: 150_000, currency: "MXN" };

describe("PayPal: orden", () => {
  it("formatea el monto con dos decimales y elige el servidor por modo", () => {
    expect(ppAmount(150_000)).toBe("1500.00");
    expect(ppAmount(5)).toBe("0.05");
    expect(ppAmount(123_45)).toBe("123.45");
    expect(ppBaseUrl("sandbox")).toContain("sandbox");
    expect(ppBaseUrl("live")).not.toContain("sandbox");
  });

  it("arma la orden con la referencia del cobro y las URLs de regreso", () => {
    const b = buildOrderBody({
      paymentLinkId: "pl_1",
      amountCents: 150_000,
      currency: "mxn",
      description: "Servicio A",
      returnUrl: "https://crm/x/return",
      cancelUrl: "https://crm",
    }) as {
      intent: string;
      purchase_units: { custom_id: string; reference_id: string; amount: { currency_code: string; value: string } }[];
      payment_source: { paypal: { experience_context: { return_url: string; user_action: string } } };
    };
    expect(b.intent).toBe("CAPTURE");
    expect(b.purchase_units[0]).toMatchObject({
      custom_id: "pl_1",
      reference_id: "pl_1",
      amount: { currency_code: "MXN", value: "1500.00" },
    });
    expect(b.payment_source.paypal.experience_context.return_url).toBe("https://crm/x/return");
    expect(b.payment_source.paypal.experience_context.user_action).toBe("PAY_NOW");
  });

  it("toma el link de pago (payer-action o approve)", () => {
    expect(pickApproveUrl([{ rel: "self", href: "a" }, { rel: "payer-action", href: "b" }])).toBe("b");
    expect(pickApproveUrl([{ rel: "approve", href: "c" }])).toBe("c");
    expect(pickApproveUrl([{ rel: "self", href: "a" }])).toBeNull();
    expect(pickApproveUrl(undefined)).toBeNull();
  });
});

describe("PayPal: ¿cobrada?", () => {
  const done = {
    status: "COMPLETED",
    purchase_units: [
      {
        custom_id: "pl_1",
        payments: { captures: [{ status: "COMPLETED", amount: { currency_code: "MXN", value: "1500.00" } }] },
      },
    ],
  };

  it("completada de este cobro y por el monto", () => {
    expect(isOrderCompleted(done)).toBe(true);
    expect(isCompletedOrderFor(done, link)).toBe(true);
  });

  it("rechaza aprobada sin capturar, otro cobro, menos monto u otra moneda", () => {
    expect(isCompletedOrderFor({ ...done, status: "APPROVED", purchase_units: [{ custom_id: "pl_1" }] }, link)).toBe(false);
    expect(isCompletedOrderFor({ ...done, purchase_units: [{ ...done.purchase_units[0]!, custom_id: "pl_2" }] }, link)).toBe(false);
    const cheap = { ...done, purchase_units: [{ custom_id: "pl_1", payments: { captures: [{ status: "COMPLETED", amount: { currency_code: "MXN", value: "10.00" } }] } }] };
    expect(isCompletedOrderFor(cheap, link)).toBe(false);
    const usd = { ...done, purchase_units: [{ custom_id: "pl_1", payments: { captures: [{ status: "COMPLETED", amount: { currency_code: "USD", value: "1500.00" } }] } }] };
    expect(isCompletedOrderFor(usd, link)).toBe(false);
  });
});

describe("PayPal: eventos", () => {
  it("orden aprobada → capturar", () => {
    const e = readEvent({
      event_type: "CHECKOUT.ORDER.APPROVED",
      resource: { id: "ORD1", purchase_units: [{ custom_id: "pl_1" }] },
    });
    expect(e).toEqual({ kind: "order_approved", orderId: "ORD1", linkId: "pl_1" });
  });

  it("captura completada → confirmar", () => {
    const e = readEvent({
      event_type: "PAYMENT.CAPTURE.COMPLETED",
      resource: { id: "CAP1", custom_id: "pl_1", supplementary_data: { related_ids: { order_id: "ORD1" } } },
    });
    expect(e).toEqual({ kind: "capture_completed", orderId: "ORD1", linkId: "pl_1" });
  });

  it("ignora otros eventos", () => {
    expect(readEvent({ event_type: "BILLING.SUBSCRIPTION.CREATED", resource: { id: "x" } })).toBeNull();
    expect(readEvent({ event_type: "CHECKOUT.ORDER.APPROVED" })).toBeNull();
  });
});
