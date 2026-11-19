/**
 * PayPal — parte PURA (sin red ni BD): armado de la orden de cobro, elección del link de aprobación y lectura de
 * los eventos del webhook. Se prueba sola. Esta capa sigue la documentación de Orders v2 y NO se ha verificado contra el
 * sandbox real: por eso el conector es opcional y apagado hasta que el negocio lo conecta.
 */
export type PaypalMode = "sandbox" | "live";

export function ppBaseUrl(mode: PaypalMode): string {
  return mode === "sandbox" ? "https://api-m.sandbox.paypal.com" : "https://api-m.paypal.com";
}

/** Centavos → «1500.00» (PayPal pide el monto como cadena con 2 decimales). */
export function ppAmount(cents: number): string {
  const c = Math.round(cents);
  const sign = c < 0 ? "-" : "";
  const abs = Math.abs(c);
  return `${sign}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, "0")}`;
}

export function buildOrderBody(input: {
  paymentLinkId: string;
  amountCents: number;
  currency: string;
  description: string;
  returnUrl: string;
  cancelUrl: string;
  brandName?: string;
}): Record<string, unknown> {
  return {
    intent: "CAPTURE",
    purchase_units: [
      {
        // Las dos llegan en los eventos: con ellas se vuelve a nuestro cobro.
        reference_id: input.paymentLinkId,
        custom_id: input.paymentLinkId,
        description: input.description.slice(0, 127) || "Pago",
        amount: { currency_code: input.currency.toUpperCase(), value: ppAmount(input.amountCents) },
      },
    ],
    payment_source: {
      paypal: {
        experience_context: {
          payment_method_preference: "IMMEDIATE_PAYMENT_SOURCE_PREFERRED",
          user_action: "PAY_NOW",
          return_url: input.returnUrl,
          cancel_url: input.cancelUrl,
          ...(input.brandName ? { brand_name: input.brandName.slice(0, 127) } : {}),
        },
      },
    },
  };
}

type PpLink = { rel?: string; href?: string };

/** El link donde el cliente paga: `payer-action` (flujo nuevo) o `approve` (anterior). */
export function pickApproveUrl(links: PpLink[] | undefined): string | null {
  const l = links ?? [];
  return l.find((x) => x.rel === "payer-action")?.href ?? l.find((x) => x.rel === "approve")?.href ?? null;
}

export type PpOrder = {
  id?: string;
  status?: string;
  purchase_units?: {
    custom_id?: string;
    reference_id?: string;
    amount?: { currency_code?: string; value?: string };
    payments?: { captures?: { id?: string; status?: string; amount?: { currency_code?: string; value?: string } }[] };
  }[];
};

/** ¿La orden está cobrada (capturada y completada)? */
export function isOrderCompleted(order: PpOrder): boolean {
  if (order.status === "COMPLETED") return true;
  const caps = order.purchase_units?.[0]?.payments?.captures ?? [];
  return caps.some((c) => c.status === "COMPLETED");
}

/** ¿Cobrada por al menos lo esperado, en la moneda esperada y para ESTE cobro? */
export function isCompletedOrderFor(
  order: PpOrder,
  link: { id: string; amountCents: number; currency: string }
): boolean {
  if (!isOrderCompleted(order)) return false;
  const unit = order.purchase_units?.[0];
  if (!unit) return false;
  if (unit.custom_id !== link.id && unit.reference_id !== link.id) return false;
  const cap = unit.payments?.captures?.find((c) => c.status === "COMPLETED");
  const amount = cap?.amount ?? unit.amount;
  if (!amount?.value) return false;
  if (amount.currency_code && amount.currency_code.toUpperCase() !== link.currency.toUpperCase()) return false;
  return Math.round(Number(amount.value) * 100) >= link.amountCents;
}

export type PpEvent = {
  event_type?: string;
  resource?: {
    id?: string;
    status?: string;
    custom_id?: string;
    supplementary_data?: { related_ids?: { order_id?: string } };
    purchase_units?: { custom_id?: string; reference_id?: string }[];
  };
};

/** Qué hacer con un evento: aprobar→capturar la orden, o confirmar un cobro ya completado. */
export function readEvent(
  event: PpEvent
): { kind: "order_approved"; orderId: string; linkId: string | null } | { kind: "capture_completed"; orderId: string | null; linkId: string | null } | null {
  const r = event.resource;
  if (!r) return null;
  if (event.event_type === "CHECKOUT.ORDER.APPROVED" && r.id) {
    const unit = r.purchase_units?.[0];
    return { kind: "order_approved", orderId: r.id, linkId: unit?.custom_id ?? unit?.reference_id ?? null };
  }
  if (event.event_type === "PAYMENT.CAPTURE.COMPLETED") {
    return {
      kind: "capture_completed",
      orderId: r.supplementary_data?.related_ids?.order_id ?? null,
      linkId: r.custom_id ?? null,
    };
  }
  return null;
}
