import { createHmac } from "node:crypto";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { createSim, model, warmUp } from "./harness";
import { GIROS_TODOS, sembrarGiro, type Giro } from "./giros10";

const afterTasks: Promise<unknown>[] = [];
vi.mock("@/lib/db", async () => (await import("./harness")).dbModule());
vi.mock("@/server/inbox/send", async (orig) => (await import("./harness")).sendModule(await orig()));
vi.mock("@/lib/ai", async (orig) => (await import("./harness")).aiModule(await orig()));
vi.mock("@/server/notify/owner-telegram", () => ({ notifyOwnerViaTelegram: vi.fn(async () => undefined) }));
vi.mock("next/server", async (orig) => ({
  ...(await orig<typeof import("next/server")>()),
  // `after` corre el trabajo después de responder; aquí se espera para poder comprobar su resultado.
  after: (fn: () => Promise<unknown>) => {
    afterTasks.push(fn());
  },
}));
// El proveedor de pagos es simulado: ninguna prueba toca Stripe ni la red.
vi.mock("@/server/payments/providers", async (orig) => ({
  ...(await orig<typeof import("@/server/payments/providers")>()),
  getAdapter: () => ({
    createLink: async (i: { paymentLinkId: string }) => ({ externalId: `plink_${i.paymentLinkId}`, url: `https://pago.test/${i.paymentLinkId}` }),
  }),
}));

beforeAll(warmUp, 180_000);

const PAGOS_ORIGINAL = process.env.PAGOS;
afterEach(() => {
  process.env.PAGOS = PAGOS_ORIGINAL;
});

/**
 * El recorrido COMPLETO de un cliente, igual en los 10 giros: pregunta el precio, dice qué quiere, pide pagar, el pago se
 * confirma por el webhook firmado y el sistema registra la venta, baja el inventario, mueve al cliente a «ganado» y se lo
 * confirma por el chat. Es la prueba previa a un pago real: todo lo que depende de nuestro código, sin tocar a Stripe.
 */
const WEBHOOK_SECRET = "whsec_recorrido";

async function negocioEnVenta(g: Giro, opts: { ventaAutomatica: boolean }) {
  process.env.PAGOS = "on";
  const sim = await createSim({
    name: g.negocio,
    organization: { autoRecordSales: opts.ventaAutomatica },
    agent: { paymentLinksEnabled: true },
  });
  await sembrarGiro(sim, g);
  const schema = await import("@/lib/db/schema");
  const { eq, and } = await import("drizzle-orm");
  const { saveStripeCredentials } = await import("@/server/payments/credentials");
  const { webhookToken } = await saveStripeCredentials({ organizationId: sim.organizationId, secretKey: "sk_test_recorrido", webhookSecret: WEBHOOK_SECRET });
  // Inventario: 3 unidades del artículo por el que va a preguntar el cliente.
  const [item] = await sim.db.select().from(schema.catalogItem).where(and(eq(schema.catalogItem.organizationId, sim.organizationId), eq(schema.catalogItem.name, g.consulta.nombre)));
  await sim.db.update(schema.catalogItem).set({ stock: 3 } as never).where(eq(schema.catalogItem.id, item!.id));
  const conv = await sim.conversation();
  // En producción el trato nace al llegar el primer mensaje (la recepción real); el simulador inserta los mensajes directo.
  const { createLeadForContact } = await import("@/server/inbox/lead-activity");
  await createLeadForContact({ organizationId: sim.organizationId, contactId: conv.contactId, source: "sistema" });
  const stock = async () => (await sim.db.select({ s: schema.catalogItem.stock }).from(schema.catalogItem).where(eq(schema.catalogItem.id, item!.id)))[0]!.s;
  const ventas = () => sim.db.select().from(schema.catalogItemSale).where(eq(schema.catalogItemSale.catalogItemId, item!.id));
  const links = () => sim.db.select().from(schema.paymentLink).where(eq(schema.paymentLink.organizationId, sim.organizationId));
  const etapaDelLead = async () => {
    const [l] = await sim.db.select({ kind: schema.pipelineStage.kind }).from(schema.lead).innerJoin(schema.pipelineStage, eq(schema.pipelineStage.id, schema.lead.stageId)).where(eq(schema.lead.contactId, conv.contactId));
    return l?.kind ?? null;
  };
  async function pagoConfirmado(externalId: string) {
    const { POST } = await import("@/app/api/webhooks/stripe/[webhookToken]/route");
    const body = JSON.stringify({ type: "checkout.session.completed", data: { object: { payment_link: externalId, payment_status: "paid" } } });
    const t = Math.floor(Date.now() / 1000);
    const v1 = createHmac("sha256", WEBHOOK_SECRET).update(`${t}.${body}`).digest("hex");
    const res = await POST(new Request("http://x/webhook", { method: "POST", body, headers: { "stripe-signature": `t=${t},v1=${v1}` } }), { params: Promise.resolve({ webhookToken }) });
    await Promise.all(afterTasks.splice(0));
    return res;
  }
  const mensajesSalientes = async () =>
    (await sim.db.select().from(schema.message).where(eq(schema.message.conversationId, sim.conversationId))).filter((m) => m.direction === "out").map((m) => m.text ?? "").join("\n");
  return { sim, stock, ventas, links, etapaDelLead, pagoConfirmado, mensajesSalientes };
}

describe.each(GIROS_TODOS)("recorrido de compra · $id", (g) => {
  it("precio → «lo quiero» → link → pago confirmado → venta, inventario, etapa y aviso al cliente", async () => {
    const t = await negocioEnVenta(g, { ventaAutomatica: true });

    // 1. Pregunta el precio: la ficha exacta, por código.
    const precio = await t.sim.say(`¿Cuánto cuesta ${g.consulta.frase}?`);
    expect(precio.modelCalls).toBe(0);
    expect(precio.text).toContain(`$${g.consulta.precio.toLocaleString("en-US", { minimumFractionDigits: 2 })}`);

    // 2. Dice qué quiere: el modelo lo guarda en la ficha (el concepto del cobro).
    await t.sim.say(
      `Me interesa ${g.consulta.frase}`,
      model.action({ action: "update_lead", note: "Quiere comprar", ficha: { producto: g.consulta.nombre }, reply: "¡Perfecto! Cuando quieras te mando el link de pago." })
    );

    // 3. Pide pagar: el link sale por código con el monto exacto y el artículo ligado.
    const pide = await t.sim.say("Quiero pagar");
    expect(pide.modelCalls).toBe(0);
    expect(pide.text).toContain("https://pago.test/");
    const [link] = await t.links();
    expect(link!.amountCents).toBe(Math.round(g.consulta.precio * 100));
    expect(link!.catalogItemId).toBeTruthy();
    expect(link!.status).toBe("created");
    // Mandar el link NO vende ni descuenta nada: solo el pago confirmado.
    expect(await t.ventas()).toHaveLength(0);
    expect(await t.stock()).toBe(3);

    // 4. El proveedor confirma el pago (webhook firmado).
    const res = await t.pagoConfirmado(link!.stripePaymentLinkId);
    expect(res.status).toBe(200);
    const [pagado] = await t.links();
    expect(pagado!.status).toBe("paid");
    expect(await t.ventas()).toHaveLength(1);
    expect(await t.stock()).toBe(2);
    expect(await t.etapaDelLead()).toBe("won");
    expect(await t.mensajesSalientes()).toContain("Confirmamos tu pago");

    // 5. Stripe reenvía el mismo evento: no se vende dos veces ni se avisa dos veces.
    await t.pagoConfirmado(link!.stripePaymentLinkId);
    expect(await t.ventas()).toHaveLength(1);
    expect(await t.stock()).toBe(2);
    expect((await t.mensajesSalientes()).match(/Confirmamos tu pago/g)).toHaveLength(1);
  });

  it("con la casilla de ventas apagada (de fábrica) el pago se confirma pero no toca ventas ni inventario", async () => {
    const t = await negocioEnVenta(g, { ventaAutomatica: false });
    await t.sim.say(
      `Me interesa ${g.consulta.frase}`,
      model.action({ action: "update_lead", note: "Quiere comprar", ficha: { producto: g.consulta.nombre }, reply: "Perfecto." })
    );
    const pide = await t.sim.say("Quiero pagar");
    expect(pide.text).toContain("https://pago.test/");
    const [link] = await t.links();
    await t.pagoConfirmado(link!.stripePaymentLinkId);
    expect((await t.links())[0]!.status).toBe("paid");
    expect(await t.etapaDelLead()).toBe("won");
    expect(await t.ventas()).toHaveLength(0);
    expect(await t.stock()).toBe(3);
  });

  // El modelo a veces manda solo la ficha, sin nota (o con la nota vacía): antes el esquema lo rechazaba, el turno se
  // rescataba solo como texto y el dato del cliente se perdía, así que el cobro no se podía resolver.
  for (const [nombre, extra] of [["sin nota", {}], ["con la nota vacía", { note: "" }]] as const) {
    it(`si el modelo guarda la ficha ${nombre}, el dato se conserva y el cobro se resuelve por código`, async () => {
      const t = await negocioEnVenta(g, { ventaAutomatica: true });
      const guardar = await t.sim.say(
        `Me interesa ${g.consulta.frase}`,
        model.action({ action: "update_lead", ...extra, ficha: { producto: g.consulta.nombre }, reply: "Perfecto, ¿te mando el link de pago?" })
      );
      expect(guardar.text).toContain("te mando el link");
      const pide = await t.sim.say("Quiero pagar");
      expect(pide.modelCalls).toBe(0);
      expect(pide.text).toContain("https://pago.test/");
      expect(await t.links()).toHaveLength(1);
    });
  }
});
