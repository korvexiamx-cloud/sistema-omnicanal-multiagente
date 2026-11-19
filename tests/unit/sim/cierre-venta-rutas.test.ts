import { createHmac } from "node:crypto";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { createSim, warmUp } from "./harness";

/**
 * Las dos puertas del cierre de venta contra la base real (PGlite): la ruta del interruptor y el webhook de Stripe
 * con firma de verdad, desde el evento firmado hasta la venta registrada. Falta solo lo que pone Stripe (su servidor).
 */

const session = { organizationId: "", userId: "u_1", role: "owner" };
const afterTasks: Promise<unknown>[] = [];

vi.mock("@/lib/db", async () => (await import("./harness")).dbModule());
vi.mock("@/server/inbox/send", async (orig) => (await import("./harness")).sendModule(await orig()));
vi.mock("@/lib/ai", async (orig) => (await import("./harness")).aiModule(await orig()));
vi.mock("next/server", async (orig) => ({
  ...(await orig<typeof import("next/server")>()),
  // `after` corre el trabajo después de responder; aquí se espera para poder comprobar su resultado.
  after: (fn: () => Promise<unknown>) => {
    afterTasks.push(fn());
  },
}));
vi.mock("@/lib/api", () => ({
  apiError: (status: number, code: string, message: string) => Response.json({ error: { code, message } }, { status }),
  parseBody: async (req: Request, schema: { safeParse: (v: unknown) => { success: boolean; data?: unknown } }) => {
    const r = schema.safeParse(await req.json());
    return r.success ? { ok: true, data: r.data } : { ok: false, response: Response.json({ error: "invalid" }, { status: 400 }) };
  },
  withCapability: (_cap: string, handler: (s: unknown, req: Request) => Promise<Response>) => (req?: Request) => handler(session, req as Request),
}));

beforeAll(warmUp, 180_000);

const put = (body: unknown) =>
  import("@/app/api/catalog/settings/route").then(({ PUT }) =>
    PUT(new Request("http://x/api/catalog/settings", { method: "PUT", body: JSON.stringify(body) }))
  );

describe("/api/catalog/settings", () => {
  it("de fábrica está apagado, se enciende, se guarda y se apaga", async () => {
    const sim = await createSim({ name: "Negocio A" });
    session.organizationId = sim.organizationId;
    const { GET } = await import("@/app/api/catalog/settings/route");

    expect(await (await GET()).json()).toEqual({ autoRecordSales: false });
    expect(await (await put({ autoRecordSales: true })).json()).toEqual({ autoRecordSales: true });
    expect(await (await GET()).json()).toEqual({ autoRecordSales: true });
    expect(await (await put({ autoRecordSales: false })).json()).toEqual({ autoRecordSales: false });
    expect(await (await GET()).json()).toEqual({ autoRecordSales: false });
  });

  it("cada negocio tiene el suyo: encender uno no enciende al otro", async () => {
    const a = await createSim({ name: "Negocio A" });
    const b = await createSim({ name: "Negocio B" });
    const { GET } = await import("@/app/api/catalog/settings/route");
    session.organizationId = a.organizationId;
    await put({ autoRecordSales: true });
    session.organizationId = b.organizationId;
    expect(await (await GET()).json()).toEqual({ autoRecordSales: false });
    session.organizationId = a.organizationId;
    expect(await (await GET()).json()).toEqual({ autoRecordSales: true });
  });

  it("un cuerpo inválido se rechaza con 400 y no cambia nada", async () => {
    const sim = await createSim({ name: "Negocio C" });
    session.organizationId = sim.organizationId;
    expect((await put({ autoRecordSales: "si" })).status).toBe(400);
    expect((await put({})).status).toBe(400);
    const { GET } = await import("@/app/api/catalog/settings/route");
    expect(await (await GET()).json()).toEqual({ autoRecordSales: false });
  });

  it("sin la bandera CATALOGO la ruta no existe (404)", async () => {
    const sim = await createSim({ name: "Negocio D" });
    session.organizationId = sim.organizationId;
    const { GET } = await import("@/app/api/catalog/settings/route");
    const prev = process.env.CATALOGO;
    process.env.CATALOGO = "off";
    try {
      expect((await GET()).status).toBe(404);
      expect((await put({ autoRecordSales: true })).status).toBe(404);
    } finally {
      process.env.CATALOGO = prev;
    }
  });
});

describe("webhook de Stripe → venta registrada", () => {
  const WEBHOOK_SECRET = "whsec_prueba_cierre_venta";

  async function negocioConLinkPorPagar(autoRecordSales: boolean) {
    const sim = await createSim({ name: "Tienda", organization: { autoRecordSales } });
    const schema = await import("@/lib/db/schema");
    const { newId } = await import("@/lib/db/ids");
    const { eq } = await import("drizzle-orm");
    const { saveStripeCredentials } = await import("@/server/payments/credentials");
    const { webhookToken } = await saveStripeCredentials({
      organizationId: sim.organizationId,
      secretKey: "sk_test_prueba",
      webhookSecret: WEBHOOK_SECRET,
    });
    const conv = await sim.conversation();
    const [stage] = await sim.db
      .select({ id: schema.pipelineStage.id })
      .from(schema.pipelineStage)
      .where(eq(schema.pipelineStage.organizationId, sim.organizationId))
      .limit(1);
    const itemId = newId("catalogItem");
    await sim.db.insert(schema.catalogItem).values({
      id: itemId,
      organizationId: sim.organizationId,
      kind: "producto",
      name: "Refacción X",
      priceCents: 50_000,
      stock: 5,
    } as never);
    const leadId = newId("lead");
    await sim.db.insert(schema.lead).values({ id: leadId, organizationId: sim.organizationId, contactId: conv.contactId, stageId: stage!.id } as never);
    const externalId = `plink_${newId("paymentLink")}`;
    await sim.db.insert(schema.paymentLink).values({
      id: newId("paymentLink"),
      organizationId: sim.organizationId,
      leadId,
      conversationId: sim.conversationId,
      stripePaymentLinkId: externalId,
      provider: "stripe",
      url: "https://pago.test/x",
      amountCents: 50_000,
      currency: "MXN",
      catalogItemId: itemId,
      status: "created",
    } as never);
    return { sim, schema, eq, itemId, externalId, webhookToken };
  }

  async function mandarEvento(webhookToken: string, externalId: string, secret = WEBHOOK_SECRET) {
    process.env.PAGOS = "on";
    const { POST } = await import("@/app/api/webhooks/stripe/[webhookToken]/route");
    const body = JSON.stringify({
      type: "checkout.session.completed",
      data: { object: { payment_link: externalId, payment_status: "paid" } },
    });
    const t = Math.floor(Date.now() / 1000);
    const v1 = createHmac("sha256", secret).update(`${t}.${body}`).digest("hex");
    const res = await POST(
      new Request("http://x/api/webhooks/stripe/" + webhookToken, { method: "POST", body, headers: { "stripe-signature": `t=${t},v1=${v1}` } }),
      { params: Promise.resolve({ webhookToken }) }
    );
    await Promise.all(afterTasks.splice(0));
    return res;
  }

  async function estado(ctx: Awaited<ReturnType<typeof negocioConLinkPorPagar>>) {
    const { sim, schema, eq, itemId, externalId } = ctx;
    const sales = await sim.db.select().from(schema.catalogItemSale).where(eq(schema.catalogItemSale.catalogItemId, itemId));
    const [item] = await sim.db.select({ stock: schema.catalogItem.stock }).from(schema.catalogItem).where(eq(schema.catalogItem.id, itemId));
    const [link] = await sim.db.select({ status: schema.paymentLink.status }).from(schema.paymentLink).where(eq(schema.paymentLink.stripePaymentLinkId, externalId));
    return { sales, stock: item!.stock, status: link!.status };
  }

  it("un evento firmado de pago registra la venta y baja el inventario (interruptor encendido)", async () => {
    const ctx = await negocioConLinkPorPagar(true);
    const res = await mandarEvento(ctx.webhookToken, ctx.externalId);
    expect(res.status).toBe(200);
    const e = await estado(ctx);
    expect(e.status).toBe("paid");
    expect(e.sales).toHaveLength(1);
    expect(e.stock).toBe(4);
  });

  it("con el interruptor apagado el pago se confirma pero no toca ventas ni inventario", async () => {
    const ctx = await negocioConLinkPorPagar(false);
    await mandarEvento(ctx.webhookToken, ctx.externalId);
    const e = await estado(ctx);
    expect(e.status).toBe("paid");
    expect(e.sales).toHaveLength(0);
    expect(e.stock).toBe(5);
  });

  it("una firma falsa se rechaza (401) y no pasa nada", async () => {
    const ctx = await negocioConLinkPorPagar(true);
    const res = await mandarEvento(ctx.webhookToken, ctx.externalId, "whsec_falso");
    expect(res.status).toBe(401);
    const e = await estado(ctx);
    expect(e.status).toBe("created");
    expect(e.sales).toHaveLength(0);
    expect(e.stock).toBe(5);
  });

  it("Stripe reenvía el mismo evento: se vende una sola vez", async () => {
    const ctx = await negocioConLinkPorPagar(true);
    await mandarEvento(ctx.webhookToken, ctx.externalId);
    await mandarEvento(ctx.webhookToken, ctx.externalId);
    const e = await estado(ctx);
    expect(e.sales).toHaveLength(1);
    expect(e.stock).toBe(4);
  });
});
