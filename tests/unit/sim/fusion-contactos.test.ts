import { beforeAll, describe, expect, it, vi } from "vitest";
import { createSim, warmUp } from "./harness";

vi.mock("@/lib/db", async () => (await import("./harness")).dbModule());
vi.mock("@/server/inbox/send", async (orig) => (await import("./harness")).sendModule(await orig()));
vi.mock("@/lib/ai", async (orig) => (await import("./harness")).aiModule(await orig()));
vi.mock("@/server/notify/owner-telegram", () => ({ notifyOwnerViaTelegram: vi.fn(async () => undefined) }));

beforeAll(warmUp, 180_000);

/**
 * Fusionar dos fichas del mismo cliente: TODO lo del duplicado pasa al principal. Antes, al borrar al duplicado, los cobros
 * manuales, el historial de servicios, las consultas y las tarjetas de lealtad desaparecían por cascada, y tickets, facturas
 * e informes quedaban sin contacto.
 */
async function escenario() {
  const sim = await createSim({ name: "Negocio de fusión" });
  const schema = await import("@/lib/db/schema");
  const { newId } = await import("@/lib/db/ids");
  const { eq, and } = await import("drizzle-orm");
  const principal = (await sim.conversation()).contactId;
  const duplicado = newId("contact");
  await sim.db.insert(schema.contact).values({
    id: duplicado,
    organizationId: sim.organizationId,
    channel: "webchat",
    waIdentity: `sim-${duplicado}`,
    name: "Cliente duplicado",
  } as never);
  const convDup = newId("conversation");
  await sim.db.insert(schema.conversation).values({
    id: convDup,
    organizationId: sim.organizationId,
    contactId: duplicado,
    channel: "webchat",
    isTest: false,
    aiEnabled: true,
  } as never);
  const org = sim.organizationId;
  return { sim, schema, newId, eq, and, principal, duplicado, convDup, org };
}

describe("fusión de contactos · no se pierde nada del duplicado", () => {
  it("cobros manuales, historial de servicios y tickets pasan al contacto principal", async () => {
    const e = await escenario();
    const { sim, schema, newId, eq, org } = e;
    await sim.db.insert(schema.manualPayment).values({
      id: newId("manualPayment"), organizationId: org, contactId: e.duplicado, amountCents: 50_000, currency: "MXN", method: "efectivo", paidAt: new Date(),
    } as never);
    await sim.db.insert(schema.leadItem).values({
      id: newId("leadItem"), organizationId: org, contactId: e.duplicado, concept: "Limpieza dental",
    } as never);
    await sim.db.insert(schema.ticket).values({
      id: newId("ticket"), organizationId: org, contactId: e.duplicado, number: 1, title: "Reclamo",
    } as never);

    const { mergeContacts } = await import("@/server/contact-merge");
    const r = await mergeContacts(org, e.principal, e.duplicado);
    expect(r.ok).toBe(true);

    const pagos = await sim.db.select().from(schema.manualPayment).where(eq(schema.manualPayment.organizationId, org));
    expect(pagos.map((p) => p.contactId)).toEqual([e.principal]);
    const items = await sim.db.select().from(schema.leadItem).where(eq(schema.leadItem.organizationId, org));
    expect(items.map((i) => i.contactId)).toEqual([e.principal]);
    const tickets = await sim.db.select().from(schema.ticket).where(eq(schema.ticket.organizationId, org));
    expect(tickets.map((t) => t.contactId)).toEqual([e.principal]);
  });

  it("las tarjetas de lealtad se SUMAN cuando ambos tienen la del mismo programa, y se conservan si solo la tiene el duplicado", async () => {
    const e = await escenario();
    const { sim, schema, newId, eq, org } = e;
    const prog1 = newId("loyaltyProgram");
    const prog2 = newId("loyaltyProgram");
    await sim.db.insert(schema.loyaltyProgram).values([
      { id: prog1, organizationId: org, name: "Café", design: {} },
      { id: prog2, organizationId: org, name: "Spa", design: {} },
    ] as never);
    await sim.db.insert(schema.loyaltyCard).values([
      { id: newId("loyaltyCard"), organizationId: org, programId: prog1, contactId: e.principal, token: `t_${newId("loyaltyCard")}`, stamps: 3, cycles: 1, redeemed: [5] },
      { id: newId("loyaltyCard"), organizationId: org, programId: prog1, contactId: e.duplicado, token: `t_${newId("loyaltyCard")}`, stamps: 4, cycles: 2, redeemed: [5, 10] },
      { id: newId("loyaltyCard"), organizationId: org, programId: prog2, contactId: e.duplicado, token: `t_${newId("loyaltyCard")}`, stamps: 2, cycles: 0, redeemed: [] },
    ] as never);

    const { mergeContacts } = await import("@/server/contact-merge");
    expect((await mergeContacts(org, e.principal, e.duplicado)).ok).toBe(true);

    const tarjetas = await sim.db.select().from(schema.loyaltyCard).where(eq(schema.loyaltyCard.organizationId, org));
    expect(tarjetas).toHaveLength(2);
    expect(tarjetas.every((t) => t.contactId === e.principal)).toBe(true);
    const cafe = tarjetas.find((t) => t.programId === prog1)!;
    expect(cafe.stamps).toBe(7);
    expect(cafe.cycles).toBe(3);
    expect([...(cafe.redeemed as number[])].sort((a, b) => a - b)).toEqual([5, 10]);
    expect(tarjetas.find((t) => t.programId === prog2)!.stamps).toBe(2);
  });

  it("con dos conversaciones, la consulta abierta del duplicado pasa a la del principal sin chocar con la que ya tenía abierta", async () => {
    const e = await escenario();
    const { sim, schema, newId, eq, org } = e;
    await sim.db.insert(schema.agentConsultation).values([
      { id: newId("agentConsultation"), organizationId: org, conversationId: sim.conversationId, contactId: e.principal, question: "¿Tienen estacionamiento?", status: "open" },
      { id: newId("agentConsultation"), organizationId: org, conversationId: e.convDup, contactId: e.duplicado, question: "¿Aceptan tarjeta?", status: "open" },
    ] as never);

    const { mergeContacts } = await import("@/server/contact-merge");
    expect((await mergeContacts(org, e.principal, e.duplicado)).ok).toBe(true);

    const consultas = await sim.db.select().from(schema.agentConsultation).where(eq(schema.agentConsultation.organizationId, org));
    expect(consultas).toHaveLength(2);
    expect(consultas.every((c) => c.contactId === e.principal && c.conversationId === sim.conversationId)).toBe(true);
    expect(consultas.filter((c) => c.status === "open")).toHaveLength(1);
  });
});
