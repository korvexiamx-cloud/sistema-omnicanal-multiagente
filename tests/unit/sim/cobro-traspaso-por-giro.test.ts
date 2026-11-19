import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { createSim, model, warmUp } from "./harness";
import { GIROS_TODOS, sembrarGiro, type Giro } from "./giros10";

vi.mock("@/lib/db", async () => (await import("./harness")).dbModule());
vi.mock("@/server/inbox/send", async (orig) => (await import("./harness")).sendModule(await orig()));
vi.mock("@/lib/ai", async (orig) => (await import("./harness")).aiModule(await orig()));
vi.mock("@/server/notify/owner-telegram", () => ({ notifyOwnerViaTelegram: vi.fn(async () => undefined) }));
// El proveedor de pagos es simulado: ninguna prueba toca Stripe ni la red.
const linksCreados: { amountCents: number; description: string }[] = [];
vi.mock("@/server/payments/providers", async (orig) => ({
  ...(await orig<typeof import("@/server/payments/providers")>()),
  getAdapter: () => ({
    createLink: async (i: { amountCents: number; description: string; paymentLinkId: string }) => {
      linksCreados.push({ amountCents: i.amountCents, description: i.description });
      return { externalId: `plink_${i.paymentLinkId}`, url: `https://pago.test/${i.paymentLinkId}` };
    },
  }),
}));

beforeAll(warmUp, 180_000);

const PAGOS_ORIGINAL = process.env.PAGOS;
afterEach(() => {
  process.env.PAGOS = PAGOS_ORIGINAL;
  linksCreados.length = 0;
});

/**
 * Cobro y traspaso a una persona en los 10 giros. Mismo núcleo para todos: el cliente elige algo del catálogo, pide pagar
 * y el CÓDIGO manda el link con el precio exacto; si pide a una persona, o dice una frase que el negocio marcó, pasa a
 * una persona sin consultar al modelo. Nada de esto depende del giro.
 */
async function negocio(g: Giro, opts: { pagos?: boolean; handoffRules?: unknown[] } = {}) {
  process.env.PAGOS = "on";
  const sim = await createSim({
    name: g.negocio,
    agent: { paymentLinksEnabled: opts.pagos ?? true, ...(opts.handoffRules ? { handoffRules: opts.handoffRules } : {}) },
  });
  await sembrarGiro(sim, g);
  const schema = await import("@/lib/db/schema");
  const { newId } = await import("@/lib/db/ids");
  const { eq } = await import("drizzle-orm");
  const { saveStripeCredentials } = await import("@/server/payments/credentials");
  await saveStripeCredentials({ organizationId: sim.organizationId, secretKey: "sk_test_prueba", webhookSecret: "whsec_prueba" });
  const conv = await sim.conversation();
  const [stage] = await sim.db.select({ id: schema.pipelineStage.id }).from(schema.pipelineStage).where(eq(schema.pipelineStage.organizationId, sim.organizationId)).limit(1);
  await sim.db.insert(schema.lead).values({ id: newId("lead"), organizationId: sim.organizationId, contactId: conv.contactId, stageId: stage!.id } as never);
  /** Lo que el agente guarda en la ficha cuando el cliente dice qué quiere (el concepto del cobro). */
  const fichaConcepto = (nombre: string) =>
    sim.db.update(schema.contact).set({ ficha: { producto: nombre } } as never).where(eq(schema.contact.id, conv.contactId));
  const links = () => sim.db.select().from(schema.paymentLink).where(eq(schema.paymentLink.organizationId, sim.organizationId));
  return { sim, fichaConcepto, links };
}

describe("10 giros · cobrar: «quiero pagar» manda el link con el precio exacto del catálogo, por código", () => {
  describe.each(GIROS_TODOS)("$id", (g) => {
    it("el link sale sin modelo, con el monto y el artículo del catálogo", async () => {
      const { sim, fichaConcepto, links } = await negocio(g);
      await fichaConcepto(g.consulta.nombre);
      const r = await sim.say("Quiero pagar");
      expect(r.modelCalls).toBe(0);
      expect(r.text).toContain("https://pago.test/");
      const filas = await links();
      expect(filas).toHaveLength(1);
      expect(filas[0]!.amountCents).toBe(Math.round(g.consulta.precio * 100));
      expect(filas[0]!.catalogItemId).toBeTruthy();
      expect(linksCreados).toHaveLength(1);
    });

    it("sin saber qué compra, NO adivina un cobro: no hay link", async () => {
      const { sim, links } = await negocio(g);
      const r = await sim.say("Quiero pagar", model.reply("Con gusto, ¿qué te gustaría pagar?"));
      expect(r.text).not.toContain("https://pago.test/");
      expect(await links()).toHaveLength(0);
    });

    it("con el interruptor de pagos del agente apagado no manda links", async () => {
      const { sim, fichaConcepto, links } = await negocio(g, { pagos: false });
      await fichaConcepto(g.consulta.nombre);
      const r = await sim.say("Quiero pagar", model.reply("Un asesor te ayuda con el pago."));
      expect(r.text).not.toContain("https://pago.test/");
      expect(await links()).toHaveLength(0);
    });

    it("«no quiero pagar» y «¿aceptan tarjeta?» no son pedir el link", async () => {
      const { sim, fichaConcepto, links } = await negocio(g);
      await fichaConcepto(g.consulta.nombre);
      await sim.say("No quiero pagar todavía", model.reply("Sin problema, aquí estoy."));
      await sim.say("¿Aceptan tarjeta?", model.reply("Sí, aceptamos tarjeta."));
      expect(await links()).toHaveLength(0);
    });
  });
});

describe("10 giros · pasar con una persona", () => {
  describe.each(GIROS_TODOS)("$id", (g) => {
    it("«quiero hablar con una persona» pasa por código, sin modelo", async () => {
      const { sim } = await negocio(g);
      await sim.say("Quiero hablar con una persona");
      expect((await sim.conversation()).handoffAt).not.toBeNull();
    });

    it("«no quiero hablar con un asesor» NO pasa a una persona", async () => {
      const { sim } = await negocio(g);
      await sim.say("No quiero hablar con un asesor, dime tú", model.reply("Claro, con gusto te ayudo."));
      expect((await sim.conversation()).handoffAt).toBeNull();
    });

    it("una frase marcada por el negocio pasa a una persona por código, antes del modelo", async () => {
      const reglas = [{ id: "buy", name: "Quiere comprar", phrases: ["lo quiero", "me lo llevo"], message: "", enabled: true }];
      const { sim } = await negocio(g, { handoffRules: reglas });
      const r = await sim.say(`Me lo llevo, ${g.consulta.frase} es perfecto`);
      expect(r.modelCalls).toBe(0);
      expect((await sim.conversation()).handoffAt).not.toBeNull();
    });

    it("sin esa regla, la misma frase la contesta el modelo y no hay traspaso", async () => {
      const { sim } = await negocio(g);
      await sim.say(`Me lo llevo, ${g.consulta.frase} es perfecto`, model.reply("¡Qué gusto! Te cuento cómo seguir."));
      expect((await sim.conversation()).handoffAt).toBeNull();
    });
  });
});
