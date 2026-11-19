import { afterEach, describe, expect, it, vi } from "vitest";
import { createPaymentLink, stripeUnitAmount } from "@/server/payments/stripe";

describe("Stripe: monedas sin decimales", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("el CRM guarda centavos; CLP/JPY van en unidades enteras", () => {
    expect(stripeUnitAmount(100_000, "CLP")).toBe(1000);
    expect(stripeUnitAmount(100_000, "clp")).toBe(1000);
    expect(stripeUnitAmount(50_000, "JPY")).toBe(500);
    expect(stripeUnitAmount(50_000, "MXN")).toBe(50_000);
    expect(stripeUnitAmount(12_345, "USD")).toBe(12_345);
  });

  it("el link de 1,000 CLP se crea por 1000, no por 100000", async () => {
    let body = "";
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_u: string, init: { body?: string }) => {
        body = String(init.body ?? "");
        return new Response(JSON.stringify({ id: "plink_2", url: "https://buy.stripe.test/y" }), { status: 200 });
      })
    );
    await createPaymentLink("sk_test_x", { amountCents: 100_000, currency: "CLP", description: "Servicio", leadId: "ld_1", organizationId: "org_1" });
    expect(new URLSearchParams(body).get("line_items[0][price_data][unit_amount]")).toBe("1000");
  });
});
