import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createSim, warmUp } from "./harness";

const fake = vi.hoisted(() => ({
  created: [] as { externalId: string; url: string; amountCents: number }[],
  deactivated: [] as string[],
  /** Nunca se reinicia: el id externo del proveedor es único en la base compartida entre pruebas. */
  seq: 0,
}));

vi.mock("@/lib/db", async () => (await import("./harness")).dbModule());
vi.mock("@/server/inbox/send", async (orig) => (await import("./harness")).sendModule(await orig()));
vi.mock("@/lib/ai", async (orig) => (await import("./harness")).aiModule(await orig()));
vi.mock("@/server/notify/owner-telegram", () => ({ notifyOwnerViaTelegram: vi.fn(async () => undefined) }));
vi.mock("@/server/payments/providers", async (orig) => {
  const original = (await orig()) as Record<string, unknown>;
  return {
    ...original,
    resolveProvider: async () => "stripe",
    getAdapter: () => ({
      isConnected: async () => true,
      isPaid: async () => false,
      deactivate: async (_org: string, externalId: string) => {
        fake.deactivated.push(externalId);
      },
      createLink: async (i: { amountCents: number }) => {
        const n = ++fake.seq;
        const c = { externalId: `ext_${n}`, url: `https://pago.test/${n}`, amountCents: i.amountCents };
        fake.created.push(c);
        return { externalId: c.externalId, url: c.url };
      },
    }),
  };
});

beforeAll(warmUp, 180_000);
beforeEach(() => {
  fake.created.length = 0;
  fake.deactivated.length = 0;
});

async function negocio() {
  const sim = await createSim({ name: "Negocio de cobro" });
  const schema = await import("@/lib/db/schema");
  const { newId } = await import("@/lib/db/ids");
  const { eq } = await import("drizzle-orm");
  const conv = await sim.conversation();
  const [stage] = await sim.db
    .select({ id: schema.pipelineStage.id })
    .from(schema.pipelineStage)
    .where(eq(schema.pipelineStage.organizationId, sim.organizationId))
    .limit(1);
  const leadId = newId("lead");
  await sim.db.insert(schema.lead).values({ id: leadId, organizationId: sim.organizationId, contactId: conv.contactId, stageId: stage!.id } as never);
  const links = () => sim.db.select().from(schema.paymentLink).where(eq(schema.paymentLink.organizationId, sim.organizationId));
  const cobrar = async (over: Record<string, unknown> = {}) => {
    const { sendPaymentLink } = await import("@/server/payments/links");
    return sendPaymentLink({
      organizationId: sim.organizationId,
      conversationId: sim.conversationId,
      leadId,
      amountCents: 80_000,
      currency: "MXN",
      description: "Servicio",
      ...over,
    } as never);
  };
  return { sim, schema, links, cobrar, leadId, eq };
}

describe("link de pago · idempotencia", () => {
  it("el mismo cobro pedido dos veces crea UN solo link y manda el mismo enlace", async () => {
    const { sim, links, cobrar } = await negocio();
    const a = await cobrar();
    const b = await cobrar();
    expect(a.ok).toBe(true);
    expect(b).toEqual(a);
    expect(fake.created[0]!.url).toBe((a as { url: string }).url);
    expect(fake.created).toHaveLength(1);
    expect(await links()).toHaveLength(1);
    const enviados = (await sim.messages()).filter((m) => m.direction === "out");
    expect(enviados).toHaveLength(2); // al cliente se le contesta las dos veces, con el mismo link
  });

  it("otro monto o el cobro de otro artículo SÍ crea un link nuevo", async () => {
    const { links, cobrar, sim, schema } = await negocio();
    const { newId } = await import("@/lib/db/ids");
    await cobrar();
    await cobrar({ amountCents: 90_000 });
    const itemId = newId("catalogItem");
    await sim.db.insert(schema.catalogItem).values({ id: itemId, organizationId: sim.organizationId, kind: "servicio", name: "Otro", priceCents: 80_000 } as never);
    await cobrar({ catalogItemId: itemId });
    expect(fake.created).toHaveLength(3);
    expect(await links()).toHaveLength(3);
  });

  it("un link pendiente viejo (de hace horas) no se reutiliza", async () => {
    const { links, cobrar, sim, schema, eq } = await negocio();
    await cobrar();
    await sim.db
      .update(schema.paymentLink)
      .set({ createdAt: new Date(Date.now() - 3 * 3600_000) })
      .where(eq(schema.paymentLink.organizationId, sim.organizationId));
    await cobrar();
    expect(fake.created).toHaveLength(2);
    expect(await links()).toHaveLength(2);
  });

  it("un link ya pagado no se reutiliza: un cobro nuevo es otro link", async () => {
    const { links, cobrar, sim, schema, eq } = await negocio();
    await cobrar();
    await sim.db.update(schema.paymentLink).set({ status: "paid" }).where(eq(schema.paymentLink.organizationId, sim.organizationId));
    await cobrar();
    expect(fake.created).toHaveLength(2);
    expect(await links()).toHaveLength(2);
  });
});

describe("link de pago · al pagarse se desactiva en el proveedor", () => {
  it("el link pagado queda archivado para que no se pueda pagar otra vez", async () => {
    const { cobrar, sim } = await negocio();
    await cobrar();
    const { markPaymentLinkPaid } = await import("@/server/payments/links");
    const externalId = fake.created[0]!.externalId;
    await markPaymentLinkPaid(sim.organizationId, externalId);
    await vi.waitFor(() => expect(fake.deactivated).toEqual([externalId]));
  });
});
