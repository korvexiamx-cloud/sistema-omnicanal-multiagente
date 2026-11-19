import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { createSim, model, warmUp } from "./harness";
import { cargarFichas, sembrarFicha } from "./fichas";

vi.mock("@/lib/db", async () => (await import("./harness")).dbModule());
vi.mock("@/server/inbox/send", async (orig) => (await import("./harness")).sendModule(await orig()));
vi.mock("@/lib/ai", async (orig) => (await import("./harness")).aiModule(await orig()));
vi.mock("@/server/notify/owner-telegram", () => ({ notifyOwnerViaTelegram: vi.fn(async () => undefined) }));

beforeAll(warmUp, 180_000);

/**
 * COHERENCIA ENTRE MÓDULOS. Las banderas AGENDA y CATALOGO son de la INSTANCIA (variables de entorno): un negocio puede
 * vivir en una instancia con un módulo apagado, o encendido pero sin usarlo. El agente no debe prometer ni afirmar nada
 * de un módulo que ese negocio no tiene. Se leen de `process.env` en cada turno, así que se cambian por prueba.
 */
const original = { AGENDA: process.env.AGENDA, CATALOGO: process.env.CATALOGO };
afterEach(() => {
  process.env.AGENDA = original.AGENDA;
  process.env.CATALOGO = original.CATALOGO;
});

const ficha = (id: string) => cargarFichas().find((f) => f.id === id)!;
async function negocio(id: string, env: { AGENDA: "on" | "off"; CATALOGO?: "on" | "off" }) {
  Object.assign(process.env, { CATALOGO: "on", ...env });
  const f = ficha(id);
  const sim = await createSim({ name: f.negocio });
  await sembrarFicha(sim, f);
  return { f, sim };
}
const systemDe = (r: { lastPrompt: { role: string; content: string }[] }) =>
  r.lastPrompt.filter((m) => m.role === "system").map((m) => m.content).join("\n");

describe("coherencia · Agenda apagada en la instancia", () => {
  it("la ficha de precio NO ofrece horarios ni agendar", async () => {
    const { sim } = await negocio("dentista-sonrisa-norte", { AGENDA: "off" });
    const r = await sim.say("¿Cuánto cuesta la limpieza dental?");
    expect(r.modelCalls).toBe(0);
    expect(r.text).toContain("$650");
    expect(r.text).not.toMatch(/horarios disponibles|agendar/i);
  });

  it("«quiero agendar una cita» no muestra horarios de una agenda que no existe: lo decide el modelo", async () => {
    const { sim } = await negocio("dentista-sonrisa-norte", { AGENDA: "off" });
    const r = await sim.say("Quiero agendar una cita", model.reply("Con gusto, un asesor te ayuda con tu cita."));
    expect(r.modelCalls).toBe(1);
    expect(r.text).not.toMatch(/horarios disponibles|➡️/);
  });

  it("el modelo no recibe las acciones de agenda (offer_slots, book_slot…)", async () => {
    const { sim } = await negocio("dentista-sonrisa-norte", { AGENDA: "off" });
    const r = await sim.say("¿Tienen algo para mañana?", model.reply("Déjame ayudarte."));
    expect(systemDe(r)).not.toContain('"action":"book_slot"');
    expect(systemDe(r)).not.toContain('"action":"offer_slots"');
  });

  it("«¿a qué hora abren?» no se contesta con un horario por omisión: lo contesta el conocimiento (modelo)", async () => {
    const { sim } = await negocio("dentista-sonrisa-norte", { AGENDA: "off" });
    const r = await sim.say("¿A qué hora abren?", model.reply("Abrimos de lunes a viernes de 9:00 a 19:00."));
    expect(r.modelCalls).toBe(1);
  });

  it("la ubicación sí sale del conocimiento por código, con el dato del negocio", async () => {
    const { sim, f } = await negocio("dentista-sonrisa-norte", { AGENDA: "off" });
    const r = await sim.say("¿Dónde están ubicados?");
    expect(r.modelCalls).toBe(0);
    expect(r.text).toContain(f.ubicacion.slice(0, 20));
  });
});

describe("coherencia · Agenda encendida", () => {
  it("el modelo SÍ recibe las acciones de agenda", async () => {
    const { sim } = await negocio("dentista-sonrisa-norte", { AGENDA: "on" });
    const r = await sim.say("¿Tienen algo para mañana?", model.reply("Déjame ayudarte."));
    expect(systemDe(r)).toContain('"action":"book_slot"');
  });
});

describe("coherencia · Catálogo apagado en la instancia", () => {
  it("una pregunta de precio ya no se contesta con la ficha del catálogo: pasa al modelo", async () => {
    const { sim } = await negocio("dentista-sonrisa-norte", { AGENDA: "on", CATALOGO: "off" });
    const r = await sim.say("¿Cuánto cuesta la limpieza dental?", model.reply("La limpieza cuesta lo que está en nuestro conocimiento."));
    expect(r.modelCalls).toBe(1);
    expect(r.text).not.toContain("Precio: $650.00");
  });
});

describe("coherencia · Agenda encendida en la instancia pero SIN configurar en el negocio", () => {
  // `handleDirectInfo` contesta el horario con el de la agenda. Un negocio sin un solo servicio ni profesional tiene el
  // horario POR OMISIÓN (lun–vie 9:00–18:00), que no es suyo: ahí lo contesta su conocimiento (el modelo).
  it("«¿a qué hora abren?» no se contesta con el horario por omisión de la agenda: pasa al modelo y su conocimiento", async () => {
    const { sim, f } = await negocio("restaurante-el-rincon", { AGENDA: "on" });
    expect(f.horario).toContain("12:00 a 22:00");
    const r = await sim.say("¿A qué hora abren?", model.reply("Abrimos de martes a domingo de 12:00 a 22:00."));
    expect(r.modelCalls).toBe(1);
    expect(r.text).toContain("12:00 a 22:00");
    expect(r.text).not.toContain("09:00 a 18:00");
  });
});

describe("coherencia · Agenda encendida y configurada en el negocio", () => {
  it("con al menos un servicio de agenda, el horario SÍ sale de la agenda por código", async () => {
    const { sim } = await negocio("dentista-sonrisa-norte", { AGENDA: "on" });
    const schema = await import("@/lib/db/schema");
    const { newId } = await import("@/lib/db/ids");
    await sim.db.insert(schema.agendaService).values({
      id: newId("agendaService"),
      organizationId: sim.organizationId,
      name: "Limpieza dental",
      durationMinutes: 60,
    } as never);
    const r = await sim.say("¿A qué hora abren?");
    expect(r.modelCalls).toBe(0);
    expect(r.text).toMatch(/horario de atención/i);
  });
});
