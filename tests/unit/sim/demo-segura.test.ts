import { beforeAll, describe, expect, it, vi } from "vitest";
import { createSim, warmUp } from "./harness";

vi.mock("@/lib/db", async () => (await import("./harness")).dbModule());
vi.mock("@/server/inbox/send", async (orig) => (await import("./harness")).sendModule(await orig()));
vi.mock("@/lib/ai", async (orig) => (await import("./harness")).aiModule(await orig()));

beforeAll(warmUp, 180_000);

/** El botón «cargar demo» borra el conocimiento y reescribe al agente: solo es seguro con la organización realmente vacía. */
describe("demo · solo con la organización vacía", () => {
  async function vacia() {
    const sim = await createSim({ name: "Negocio nuevo" });
    const schema = await import("@/lib/db/schema");
    const { newId } = await import("@/lib/db/ids");
    const { eq } = await import("drizzle-orm");
    // El simulador deja un contacto de prueba: se quita para tener una organización recién creada.
    await sim.db.delete(schema.contact).where(eq(schema.contact.organizationId, sim.organizationId));
    await sim.db.update(schema.agentProfile).set({ tone: null, instructions: null, escalationRules: null, greeting: null } as never).where(eq(schema.agentProfile.organizationId, sim.organizationId));
    const { isDomainEmpty } = await import("@/server/seed/demo");
    return { sim, schema, newId, eq, check: () => isDomainEmpty(sim.db as never, sim.organizationId) };
  }

  it("recién creada, sin contactos, sin conocimiento y con el agente sin configurar: está vacía", async () => {
    expect(await (await vacia()).check()).toBe(true);
  });

  it("con un contacto ya NO está vacía", async () => {
    const v = await vacia();
    const id = v.newId("contact");
    await v.sim.db.insert(v.schema.contact).values({ id, organizationId: v.sim.organizationId, channel: "webchat", waIdentity: `s-${id}`, name: "X" } as never);
    expect(await v.check()).toBe(false);
  });

  it("con conocimiento ya cargado NO está vacía (la demo lo borraría)", async () => {
    const v = await vacia();
    await v.sim.db.insert(v.schema.kbEntry).values({ id: v.newId("kbEntry"), organizationId: v.sim.organizationId, kind: "qa", question: "¿Horario?", answer: "9 a 6" } as never);
    expect(await v.check()).toBe(false);
  });

  it("con el agente ya configurado (instrucciones o saludo) NO está vacía (la demo lo pisaría)", async () => {
    const v = await vacia();
    await v.sim.db.update(v.schema.agentProfile).set({ greeting: "¡Hola! Soy Karla." } as never).where(v.eq(v.schema.agentProfile.organizationId, v.sim.organizationId));
    expect(await v.check()).toBe(false);
  });
});
