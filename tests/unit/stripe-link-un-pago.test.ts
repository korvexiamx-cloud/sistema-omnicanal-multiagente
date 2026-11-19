import { afterEach, describe, expect, it, vi } from "vitest";
import { createPaymentLink } from "@/server/payments/stripe";

describe("Stripe: el Payment Link es de un solo pago", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("se crea con el límite de UNA sesión completada", async () => {
    let body = "";
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init: { body?: string }) => {
        body = String(init.body ?? "");
        return new Response(JSON.stringify({ id: "plink_1", url: "https://buy.stripe.test/x" }), { status: 200 });
      })
    );
    const r = await createPaymentLink("sk_test_x", { amountCents: 50_000, currency: "MXN", description: "Servicio", leadId: "ld_1", organizationId: "org_1" });
    expect(r).toEqual({ id: "plink_1", url: "https://buy.stripe.test/x" });
    const params = new URLSearchParams(body);
    expect(params.get("restrictions[completed_sessions][limit]")).toBe("1");
    expect(params.get("line_items[0][price_data][unit_amount]")).toBe("50000");
  });
});
