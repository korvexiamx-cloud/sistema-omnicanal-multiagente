import { beforeAll, describe, expect, it, vi } from "vitest";
import { createSim, warmUp } from "./harness";
import { GIROS, GIROS_TODOS, sembrarGiro, type Giro } from "./giros10";

vi.mock("@/lib/db", async () => (await import("./harness")).dbModule());
vi.mock("@/server/inbox/send", async (orig) => (await import("./harness")).sendModule(await orig()));
vi.mock("@/lib/ai", async (orig) => (await import("./harness")).aiModule(await orig()));
vi.mock("@/server/notify/owner-telegram", () => ({ notifyOwnerViaTelegram: vi.fn(async () => undefined) }));

beforeAll(warmUp, 180_000);

/**
 * La ficha de precio ofrece «¿quieres ver horarios?» solo cuando el artículo se agenda. Cuando el negocio marcó algunos
 * artículos «se agenda con cita» (su servicio de agenda queda ligado al artículo), un producto sin marca no lo ofrece;
 * sin ningún artículo marcado (agenda configurada a mano) todo sigue como antes. Mismo núcleo para cualquier giro.
 */
async function negocio(g: Giro, ligar: string[] = []) {
  const sim = await createSim({ name: g.negocio });
  await sembrarGiro(sim, g);
  const schema = await import("@/lib/db/schema");
  const { eq, and } = await import("drizzle-orm");
  if (ligar.length > 0) {
    const [servicio] = await sim.db.select().from(schema.agendaService).where(eq(schema.agendaService.organizationId, sim.organizationId)).limit(1);
    for (const nombre of ligar) {
      const [item] = await sim.db.select().from(schema.catalogItem).where(and(eq(schema.catalogItem.organizationId, sim.organizationId), eq(schema.catalogItem.name, nombre)));
      await sim.db.update(schema.agendaService).set({ catalogItemId: item!.id } as never).where(eq(schema.agendaService.id, servicio!.id));
    }
  }
  return sim;
}

describe("sin artículos marcados «se agenda con cita»: no cambia nada, en ningún giro", () => {
  describe.each(GIROS_TODOS)("$id", (g) => {
    it("la ficha de precio sigue ofreciendo horarios", async () => {
      const sim = await negocio(g);
      const r = await sim.say(`¿Cuánto cuesta ${g.consulta.frase}?`);
      expect(r.modelCalls).toBe(0);
      expect(r.text).toContain("horarios disponibles");
      expect(r.text).toContain(g.consulta.nombre);
    });
  });
});

describe("con artículos marcados: solo ellos ofrecen horarios", () => {
  const autos = GIROS.find((g) => g.id === "venta de autos")!;
  const tienda = GIROS.find((g) => g.id === "tienda de productos")!;

  it("autos: el auto con prueba de manejo ofrece horarios; el que no, no", async () => {
    const sim = await negocio(autos, ["Sedán Aura 2022"]);
    const conCita = await sim.say("¿Cuánto cuesta el Sedán Aura?");
    expect(conCita.text).toContain("horarios disponibles");
    expect(conCita.text).toContain("$289,000.00");

    const sinCita = await sim.say("¿Cuánto cuesta la Camioneta Roca?");
    expect(sinCita.modelCalls).toBe(0);
    expect(sinCita.text).not.toContain("horarios");
    expect(sinCita.text).toContain("Cuéntame qué buscas y te ayudo a elegir.");
    expect(sinCita.text).toContain("$459,000.00");
  });

  it("tienda: una chamarra no ofrece horarios si solo otro artículo se agenda", async () => {
    const sim = await negocio(tienda, ["Tenis Ruta"]);
    const producto = await sim.say("¿Cuánto cuesta la Chamarra Alpina?");
    expect(producto.text).not.toContain("horarios");
    expect(producto.text).toContain("$1,290.00");
    const agendable = await sim.say("¿Cuánto cuesta Tenis Ruta?");
    expect(agendable.text).toContain("horarios disponibles");
  });

  it("quien pide cita explícitamente la sigue recibiendo, esté o no el artículo marcado", async () => {
    const sim = await negocio(tienda, ["Tenis Ruta"]);
    const r = await sim.say("Quiero una cita");
    expect(r.modelCalls).toBe(0);
    expect(r.text).toMatch(/➡️ \d{1,2}:\d{2}/);
  });
});
