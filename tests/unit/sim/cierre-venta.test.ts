import { beforeAll, describe, expect, it, vi } from "vitest";
import { createSim, warmUp } from "./harness";

vi.mock("@/lib/db", async () => (await import("./harness")).dbModule());
vi.mock("@/server/inbox/send", async (orig) => (await import("./harness")).sendModule(await orig()));
vi.mock("@/lib/ai", async (orig) => (await import("./harness")).aiModule(await orig()));

beforeAll(warmUp, 180_000);

/** Un negocio de cualquier giro con UN artículo, un trato abierto y un link de pago ya mandado por ese artículo. */
async function negocioConCobro(opts: { itemName: string; stock: number | null; autoRecordSales: boolean; catalogItemId?: boolean }) {
  const sim = await createSim({ name: "Negocio de prueba", organization: { autoRecordSales: opts.autoRecordSales } });
  const schema = await import("@/lib/db/schema");
  const { newId } = await import("@/lib/db/ids");
  const { eq } = await import("drizzle-orm");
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
    kind: "servicio",
    name: opts.itemName,
    priceCents: 80_000,
    stock: opts.stock,
  } as never);
  const leadId = newId("lead");
  await sim.db.insert(schema.lead).values({
    id: leadId,
    organizationId: sim.organizationId,
    contactId: conv.contactId,
    stageId: stage!.id,
  } as never);
  const externalId = `ext_${newId("paymentLink")}`;
  await sim.db.insert(schema.paymentLink).values({
    id: newId("paymentLink"),
    organizationId: sim.organizationId,
    leadId,
    conversationId: sim.conversationId,
    stripePaymentLinkId: externalId,
    provider: "stripe",
    url: "https://pago.test/x",
    amountCents: 80_000,
    currency: "MXN",
    catalogItemId: opts.catalogItemId === false ? null : itemId,
    status: "created",
  } as never);
  return { sim, schema, itemId, externalId, eq };
}

async function ventasYStock(ctx: Awaited<ReturnType<typeof negocioConCobro>>) {
  const { sim, schema, itemId, eq } = ctx;
  const sales = await sim.db.select().from(schema.catalogItemSale).where(eq(schema.catalogItemSale.catalogItemId, itemId));
  const [item] = await sim.db.select({ stock: schema.catalogItem.stock }).from(schema.catalogItem).where(eq(schema.catalogItem.id, itemId));
  return { sales, stock: item!.stock };
}

describe("cierre de venta · pago confirmado", () => {
  // Giros distintos, misma lógica: el código no sabe de giros.
  for (const giro of ["Limpieza dental", "Sedán 2020", "Ramo de rosas", "Comida corrida"]) {
    it(`${giro}: con el interruptor encendido registra la venta y descuenta una unidad`, async () => {
      const ctx = await negocioConCobro({ itemName: giro, stock: 3, autoRecordSales: true });
      const { markPaymentLinkPaid } = await import("@/server/payments/links");
      await markPaymentLinkPaid(ctx.sim.organizationId, ctx.externalId);
      const { sales, stock } = await ventasYStock(ctx);
      expect(sales).toHaveLength(1);
      expect(sales[0]!.itemName).toBe(giro);
      expect(sales[0]!.priceCents).toBe(80_000);
      expect(stock).toBe(2);
    });
  }

  it("con el interruptor apagado (de fábrica) no registra ni descuenta nada", async () => {
    const ctx = await negocioConCobro({ itemName: "Limpieza dental", stock: 3, autoRecordSales: false });
    const { markPaymentLinkPaid } = await import("@/server/payments/links");
    await markPaymentLinkPaid(ctx.sim.organizationId, ctx.externalId);
    const { sales, stock } = await ventasYStock(ctx);
    expect(sales).toHaveLength(0);
    expect(stock).toBe(3);
  });

  it("un cobro libre (sin artículo del catálogo) no registra venta", async () => {
    const ctx = await negocioConCobro({ itemName: "Limpieza dental", stock: 3, autoRecordSales: true, catalogItemId: false });
    const { markPaymentLinkPaid } = await import("@/server/payments/links");
    await markPaymentLinkPaid(ctx.sim.organizationId, ctx.externalId);
    const { sales, stock } = await ventasYStock(ctx);
    expect(sales).toHaveLength(0);
    expect(stock).toBe(3);
  });

  it("el mismo pago avisado dos veces (webhook + conciliación) vende una sola vez", async () => {
    const ctx = await negocioConCobro({ itemName: "Limpieza dental", stock: 3, autoRecordSales: true });
    const { markPaymentLinkPaid } = await import("@/server/payments/links");
    await markPaymentLinkPaid(ctx.sim.organizationId, ctx.externalId);
    await markPaymentLinkPaid(ctx.sim.organizationId, ctx.externalId);
    const { sales, stock } = await ventasYStock(ctx);
    expect(sales).toHaveLength(1);
    expect(stock).toBe(2);
  });

  it("artículo agotado al pagar: no se registra la venta, el stock no baja de 0 y el pago queda confirmado", async () => {
    const ctx = await negocioConCobro({ itemName: "Limpieza dental", stock: 0, autoRecordSales: true });
    const { markPaymentLinkPaid } = await import("@/server/payments/links");
    await markPaymentLinkPaid(ctx.sim.organizationId, ctx.externalId);
    const { sales, stock } = await ventasYStock(ctx);
    expect(sales).toHaveLength(0);
    expect(stock).toBe(0);
    const [link] = await ctx.sim.db
      .select({ status: ctx.schema.paymentLink.status })
      .from(ctx.schema.paymentLink)
      .where(ctx.eq(ctx.schema.paymentLink.stripePaymentLinkId, ctx.externalId));
    expect(link!.status).toBe("paid");
  });

  it("artículo sin límite de stock (servicio) registra la venta sin tocar inventario", async () => {
    const ctx = await negocioConCobro({ itemName: "Limpieza dental", stock: null, autoRecordSales: true });
    const { markPaymentLinkPaid } = await import("@/server/payments/links");
    await markPaymentLinkPaid(ctx.sim.organizationId, ctx.externalId);
    const { sales, stock } = await ventasYStock(ctx);
    expect(sales).toHaveLength(1);
    expect(stock).toBeNull();
  });
});
